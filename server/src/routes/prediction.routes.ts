import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate, AuthRequest } from "../middleware/auth.middleware";

const router = Router();

const predictionSchema = z.object({
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  bucket: z.enum(["ZERO_TO_FIVE", "SIX_TO_TEN", "ELEVEN_PLUS"]),
});

// POST /api/matches/:id/predictions
router.post("/:id/predictions", authenticate, async (req: AuthRequest, res) => {
  try {
    const matchId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    // Validate the request body.
    const validation = predictionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid prediction data",
        errors: validation.error.flatten(),
      });
    }

    const { innings, over, bucket } = validation.data;

    if (!req.user) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    // Check whether the match exists.
    const match = await prisma.match.findUnique({
      where: { id: matchId },
    });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    if (match.status !== "LIVE") {
      return res.status(400).json({
        message: "Predictions are only allowed for live matches",
      });
    }

    // Predictions are allowed for the current or immediately
    // upcoming over only.
    if (innings !== match.currentInnings) {
      return res.status(400).json({
        message: "Invalid innings",
      });
    }

    // Check duplicate prediction before checking the over timing.
    const existingPrediction = await prisma.prediction.findUnique({
      where: {
        userId_matchId_innings_overNumber: {
          userId: req.user.id,
          matchId,
          innings,
          overNumber: over,
        },
      },
    });

    if (existingPrediction) {
      return res.status(409).json({
        message: "You have already predicted for this over",
      });
    }

    if (
      over !== match.currentOverNumber &&
      over !== match.currentOverNumber + 1
    ) {
      return res.status(400).json({
        message: "You can only predict the current or next over",
      });
    }

    // The current over is locked once its first delivery starts.
    // The next over remains open until it becomes the current over.
    if (over === match.currentOverNumber && match.currentBallInOver !== 0) {
      return res.status(409).json({
        message: "Predictions are locked because the over has started",
      });
    }

    // Create the prediction.
    const prediction = await prisma.prediction.create({
      data: {
        userId: req.user.id,
        matchId,
        innings,
        overNumber: over,
        bucket,
      },
    });

    return res.status(201).json({
      message: "Prediction submitted successfully",
      prediction,
    });
  } catch (error) {
    // Prisma unique constraint error.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "You have already predicted for this over",
      });
    }

    console.error("Prediction submission failed:", error);

    return res.status(500).json({
      message: "Failed to submit prediction",
    });
  }
});

export default router;
