import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.routes";
import { authenticate, requireRole } from "./middleware/auth.middleware";

dotenv.config();

const app = express();

// Admin-only test endpoint
app.get(
  "/api/admin/test",
  authenticate,
  requireRole("ADMIN"),
  (_req, res) => {
    res.json({
      message: "Admin access granted"
    });
  }
);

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

const PORT = Number(process.env.PORT) || 5000;

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`Krikbuzz Live API running on port ${PORT}`);
});

process.on("SIGINT", () => {
  server.close(() => {
    console.log("Server stopped.");
    process.exit(0);
  });
});

process.on("SIGTERM", () => {
  server.close(() => {
    console.log("Server stopped.");
    process.exit(0);
  });
});
