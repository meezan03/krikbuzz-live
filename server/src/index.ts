import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";

import authRoutes from "./routes/auth.routes";
import notificationRoutes from "./routes/notification.routes";
import { authenticate, requireRole } from "./middleware/auth.middleware";
import { ensureDemoMatch } from "./services/match.service";
import {
  startBallSimulator,
  stopBallSimulator,
} from "./services/ball-simulator.service";
import { prisma } from "./config/prisma";
import matchRoutes from "./routes/match.routes";
import {
  initializeWebSocket,
  closeWebSocketConnections,
} from "./services/websocket.service";

import predictionRoutes from "./routes/prediction.routes";
import chatRoutes from "./routes/chat.routes";
dotenv.config();

const app = express();

// Security and request middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Health check
app.get("/api/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
  });
});

// Authentication routes
app.use("/api/auth", authRoutes);
app.use("/api/notifications", notificationRoutes);

app.use("/api/matches", matchRoutes);

app.use("/api/matches", predictionRoutes);

app.use("/api/matches", chatRoutes);

// Admin-only test endpoint
app.get("/api/admin/test", authenticate, requireRole("ADMIN"), (_req, res) => {
  res.json({
    message: "Admin access granted",
  });
});

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    const demoMatch = await ensureDemoMatch();

    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log(`Krikbuzz Live API running on port ${PORT}`);
    });

    // Connect Redis and initialize WebSocket before starting simulation.
    await initializeWebSocket(server);
    if (process.env.RUN_SIMULATOR === "false") {
      console.log("Ball simulator disabled on this backend instance.");
    } else if (demoMatch.status === "LIVE") {
      startBallSimulator();
    } else {
      console.log(
        "Demo match is completed. Waiting for an eligible visitor to start the next match.",
      );
    }

    const shutdown = async () => {
      console.log("Shutting down Krikbuzz Live...");

      stopBallSimulator();
      await closeWebSocketConnections();

      server.close(() => {
        void prisma.$disconnect().finally(() => {
          console.log("Server stopped.");
          process.exit(0);
        });
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (error) {
    console.error("Failed to initialize Krikbuzz Live:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
}

void startServer();
