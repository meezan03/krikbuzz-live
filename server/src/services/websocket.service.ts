import { randomUUID } from "crypto";
import { WebSocket, WebSocketServer } from "ws";
import type { Server } from "http";
import Redis from "ioredis";
import { prisma } from "../config/prisma";

interface FanConnection {
  socket: WebSocket;
  matchId: string;
  lastSeq: number;
  isReplaying: boolean;
  pendingBalls: Map<number, object>;
}

interface RedisEvent {
  origin: string;
  type: "ball" | "chat";
  data: Record<string, any>;
}

const connections = new Set<FanConnection>();
const INSTANCE_ID = randomUUID();
const REDIS_CHANNEL = "krikbuzz:live-events";

let webSocketServer: WebSocketServer | null = null;
let redisPublisher: Redis | null = null;
let redisSubscriber: Redis | null = null;

function sendBall(connection: FanConnection, ball: object) {
  if (connection.socket.readyState !== WebSocket.OPEN) return;

  connection.socket.send(JSON.stringify({
    type: "ball",
    ...ball,
  }));
}

function flushPendingBalls(connection: FanConnection) {
  const sortedBalls = [...connection.pendingBalls.entries()].sort(
    ([seqA], [seqB]) => seqA - seqB,
  );

  for (const [seq, ball] of sortedBalls) {
    if (seq <= connection.lastSeq) continue;

    sendBall(connection, ball);
    connection.lastSeq = seq;
  }

  connection.pendingBalls.clear();
}

async function handleConnection(
  socket: WebSocket,
  matchId: string,
  since: number,
) {
  const connection: FanConnection = {
    socket,
    matchId,
    lastSeq: since,
    isReplaying: true,
    pendingBalls: new Map(),
  };

  connections.add(connection);

  socket.on("close", () => connections.delete(connection));

  socket.on("error", (error) => {
    console.error("WebSocket connection error:", error);
    connections.delete(connection);
  });

  try {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { lastSeq: true },
    });

    if (!match) {
      socket.close(1008, "Match not found");
      connections.delete(connection);
      return;
    }

    if (since > match.lastSeq) {
      socket.close(1008, "Invalid sequence number");
      connections.delete(connection);
      return;
    }

    const missedBalls = await prisma.ball.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
    });

    for (const ball of missedBalls) {
      if (socket.readyState !== WebSocket.OPEN) break;
      if (ball.seq <= connection.lastSeq) continue;

      sendBall(connection, ball);
      connection.lastSeq = ball.seq;
    }

    flushPendingBalls(connection);
    connection.isReplaying = false;

    console.log(
      `Fan connected to ${matchId}. Last sequence: ${connection.lastSeq}`,
    );
  } catch (error) {
    console.error("WebSocket replay error:", error);
    connections.delete(connection);

    if (socket.readyState === WebSocket.OPEN) {
      socket.close(1011, "Replay failed");
    }
  }
}

function deliverBall<T extends { matchId: string; seq: number }>(ball: T) {
  for (const connection of connections) {
    if (connection.matchId !== ball.matchId) continue;
    if (ball.seq <= connection.lastSeq) continue;

    if (connection.isReplaying) {
      connection.pendingBalls.set(ball.seq, ball);
      continue;
    }

    sendBall(connection, ball);
    connection.lastSeq = ball.seq;
  }
}

function deliverChatMessage<T extends { matchId: string }>(
  chatMessage: T,
) {
  const payload = JSON.stringify({
    type: "chat",
    ...chatMessage,
  });

  for (const connection of connections) {
    if (connection.matchId !== chatMessage.matchId) continue;
    if (connection.socket.readyState !== WebSocket.OPEN) continue;

    connection.socket.send(payload);
  }
}

function publishRedisEvent(event: RedisEvent) {
  if (!redisPublisher) return;

  void redisPublisher
    .publish(REDIS_CHANNEL, JSON.stringify(event))
    .catch((error) => {
      console.error("Redis publish failed:", error);
    });
}

export async function initializeWebSocket(server: Server) {
  const redisUrl =
    process.env.REDIS_URL || "redis://127.0.0.1:6379";

  redisPublisher = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
  });

  redisSubscriber = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
  });

  redisPublisher.on("error", (error) => {
    console.error("Redis publisher error:", error.message);
  });

  redisSubscriber.on("error", (error) => {
    console.error("Redis subscriber error:", error.message);
  });

  await Promise.all([
    redisPublisher.connect(),
    redisSubscriber.connect(),
  ]);

  redisSubscriber.on("message", (_channel, message) => {
    try {
      const event = JSON.parse(message) as RedisEvent;

      // Ignore this instance's own published event.
      if (event.origin === INSTANCE_ID) return;

      if (event.type === "ball") {
        deliverBall(event.data as {
          matchId: string;
          seq: number;
        });
      } else if (event.type === "chat") {
        deliverChatMessage(event.data as {
          matchId: string;
        });
      }
    } catch (error) {
      console.error("Invalid Redis Pub/Sub message:", error);
    }
  });

  await redisSubscriber.subscribe(REDIS_CHANNEL);

  webSocketServer = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");

      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }

      const matchId = url.searchParams.get("matchId");
      const sinceValue = url.searchParams.get("since") ?? "0";
      const since = Number(sinceValue);

      if (!matchId || !Number.isSafeInteger(since) || since < 0) {
        socket.destroy();
        return;
      }

      webSocketServer?.handleUpgrade(
        request,
        socket,
        head,
        (webSocket) => {
          void handleConnection(webSocket, matchId, since);
        },
      );
    } catch {
      socket.destroy();
    }
  });

  console.log("WebSocket service initialized.");
  console.log("Redis Pub/Sub connected and subscribed.");
  console.log(`Backend instance ID: ${INSTANCE_ID}`);
}

export function broadcastBall<
  T extends {
    matchId: string;
    seq: number;
  },
>(ball: T) {
  // Deliver immediately to fans connected to this instance.
  deliverBall(ball);

  // Relay to fans connected to other backend instances.
  publishRedisEvent({
    origin: INSTANCE_ID,
    type: "ball",
    data: ball,
  });
}

export function broadcastChatMessage<
  T extends {
    matchId: string;
  },
>(chatMessage: T) {
  deliverChatMessage(chatMessage);

  publishRedisEvent({
    origin: INSTANCE_ID,
    type: "chat",
    data: chatMessage,
  });
}

export async function closeWebSocketConnections() {
  console.log("Closing WebSocket connections...");

  for (const connection of connections) {
    connection.socket.terminate();
  }

  connections.clear();

  webSocketServer?.close();
  webSocketServer = null;

  const redisClients = [redisPublisher, redisSubscriber];
  redisPublisher = null;
  redisSubscriber = null;

  await Promise.all(
    redisClients.map(async (client) => {
      if (client && client.status === "ready") {
        await client.quit();
      } else if (client) {
        client.disconnect();
      }
    }),
  );

  console.log("WebSocket and Redis connections closed.");
}
