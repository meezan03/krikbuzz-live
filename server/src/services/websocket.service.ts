import { WebSocket, WebSocketServer } from "ws";
import type { Server } from "http";
import { prisma } from "../config/prisma";

// Each connected fan has a connection and a replay queue.
interface FanConnection {
  socket: WebSocket;
  matchId: string;
  lastSeq: number;
  isReplaying: boolean;
  pendingBalls: Map<number, object>;
}

// Store connected fans.
const connections = new Set<FanConnection>();

let webSocketServer: WebSocketServer | null = null;

// Send a ball only if the connection is open.
function sendBall(connection: FanConnection, ball: object) {
  if (connection.socket.readyState !== WebSocket.OPEN) {
    return;
  }

  connection.socket.send(
    JSON.stringify({
      type: "ball",
      ...ball,
    }),
  );
}

// Deliver queued balls in sequence order.
function flushPendingBalls(connection: FanConnection) {
  const sortedBalls = [...connection.pendingBalls.entries()].sort(
    ([seqA], [seqB]) => seqA - seqB,
  );

  for (const [seq, ball] of sortedBalls) {
    if (seq <= connection.lastSeq) {
      continue;
    }

    sendBall(connection, ball);
    connection.lastSeq = seq;
  }

  connection.pendingBalls.clear();
}

// Handle a new WebSocket connection.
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

  socket.on("close", () => {
    connections.delete(connection);
  });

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
      if (socket.readyState !== WebSocket.OPEN) {
        break;
      }

      if (ball.seq <= connection.lastSeq) {
        continue;
      }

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

// Attach WebSocket handling to the existing HTTP server.
export function initializeWebSocket(server: Server) {
  webSocketServer = new WebSocketServer({
    noServer: true,
  });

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

      webSocketServer?.handleUpgrade(request, socket, head, (webSocket) => {
        void handleConnection(webSocket, matchId, since);
      });
    } catch {
      socket.destroy();
    }
  });

  console.log("WebSocket service initialized.");
}

// Broadcast a saved ball to every connected fan of its match.
export function broadcastBall<
  T extends {
    matchId: string;
    seq: number;
  },
>(ball: T) {
  for (const connection of connections) {
    if (connection.matchId !== ball.matchId) {
      continue;
    }

    if (ball.seq <= connection.lastSeq) {
      continue;
    }

    if (connection.isReplaying) {
      connection.pendingBalls.set(ball.seq, ball);
      continue;
    }

    sendBall(connection, ball);
    connection.lastSeq = ball.seq;
  }
}

// Broadcast an approved chat message to connected fans of the match.
export function broadcastChatMessage<
  T extends {
    matchId: string;
  },
>(chatMessage: T) {
  const payload = JSON.stringify({
    type: "chat",
    ...chatMessage,
  });

  for (const connection of connections) {
    if (connection.matchId !== chatMessage.matchId) {
      continue;
    }

    if (connection.socket.readyState !== WebSocket.OPEN) {
      continue;
    }

    connection.socket.send(payload);
  }
}

// Close all connected fans during server shutdown.
export function closeWebSocketConnections() {
  console.log("Closing WebSocket connections...");

  for (const connection of connections) {
    connection.socket.terminate();
  }

  connections.clear();

  webSocketServer?.close();
  webSocketServer = null;

  console.log("All WebSocket connections closed.");
}
