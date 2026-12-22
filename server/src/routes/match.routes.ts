import { Router } from "express";
import { prisma } from "../config/prisma";

const router = Router();

// GET /api/matches
// Return matches with their current innings scoreboard.
router.get("/", async (_req, res) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: {
        createdAt: "desc",
      },
    });

    const results = await Promise.all(
      matches.map(async (match) => {
        const balls = await prisma.ball.findMany({
          where: {
            matchId: match.id,
            innings: match.currentInnings,
          },
          select: {
            totalRuns: true,
            isLegal: true,
            isWicket: true,
          },
        });

        const runs = balls.reduce((total, ball) => total + ball.totalRuns, 0);

        const wickets = balls.filter((ball) => ball.isWicket).length;

        const legalBalls = balls.filter((ball) => ball.isLegal).length;

        const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

        const runRate =
          legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;

        return {
          ...match,
          score: {
            runs,
            wickets,
            legalBalls,
            overs,
            runRate,
          },
        };
      }),
    );

    res.json({
      matches: results,
    });
  } catch (error) {
    console.error("Failed to fetch matches:", error);
    res.status(500).json({
      message: "Failed to fetch matches",
    });
  }
});

// GET /api/matches/:id/balls?since=0
// Return every stored delivery after the supplied sequence.
router.get("/:id/balls", async (req, res) => {
  try {
    const matchId = req.params.id;

    const sinceValue = req.query.since ?? "0";

    if (typeof sinceValue !== "string") {
      return res.status(400).json({
        message: "Invalid sequence number",
      });
    }

    const since = Number(sinceValue);

    if (!Number.isSafeInteger(since) || since < 0) {
      return res.status(400).json({
        message: "since must be a non-negative integer",
      });
    }

    const match = await prisma.match.findUnique({
      where: {
        id: matchId,
      },
    });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    const balls = await prisma.ball.findMany({
      where: {
        matchId,
        seq: {
          gt: since,
        },
      },
      orderBy: {
        seq: "asc",
      },
    });

    res.json({
      balls,
    });
  } catch (error) {
    console.error("Failed to fetch balls:", error);
    res.status(500).json({
      message: "Failed to fetch balls",
    });
  }
});

// GET /api/matches/:id/leaderboard
// Rank fans according to their settled prediction points.
router.get("/:id/leaderboard", async (req, res) => {
  try {
    const matchId = req.params.id;

    const match = await prisma.match.findUnique({
      where: {
        id: matchId,
      },
      select: {
        id: true,
      },
    });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    const predictions = await prisma.prediction.findMany({
      where: {
        matchId,
        isSettled: true,
      },
      select: {
        userId: true,
        points: true,
        user: {
          select: {
            name: true,
          },
        },
      },
    });

    const leaderboardMap = new Map<
      string,
      {
        userId: string;
        name: string;
        points: number;
        settledPredictions: number;
      }
    >();

    for (const prediction of predictions) {
      const existing = leaderboardMap.get(prediction.userId);

      if (existing) {
        existing.points += prediction.points;
        existing.settledPredictions += 1;
      } else {
        leaderboardMap.set(prediction.userId, {
          userId: prediction.userId,
          name: prediction.user.name,
          points: prediction.points,
          settledPredictions: 1,
        });
      }
    }

    const leaderboard = Array.from(leaderboardMap.values())
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
      .map((player, index) => ({
        rank: index + 1,
        ...player,
      }));

    return res.json({
      matchId,
      leaderboard,
    });
  } catch (error) {
    console.error("Failed to fetch leaderboard:", error);

    return res.status(500).json({
      message: "Failed to fetch leaderboard",
    });
  }
});

export default router;
