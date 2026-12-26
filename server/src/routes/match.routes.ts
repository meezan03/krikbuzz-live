import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { generateInningsSummary } from "../services/chat.service";
import { restartCompletedDemoMatchIfEligible } from "../services/match.service";
import { authenticate, requireRole } from "../middleware/auth.middleware";
import {
  pauseBallSimulator,
  startBallSimulator,
} from "../services/ball-simulator.service";

const router = Router();

const formatSchema = z.object({
  format: z.enum(["T20", "ODI"]),
});

// GET /api/matches
router.get("/", async (_req, res) => {
  try {
    // Only the simulator-enabled backend may trigger a new match.
    if (process.env.RUN_SIMULATOR !== "false") {
      const restartedMatch = await restartCompletedDemoMatchIfEligible();

      if (restartedMatch) {
        startBallSimulator();
      }
    }

    const matches = await prisma.match.findMany({
      orderBy: { createdAt: "desc" },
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

        let result: {
  winner: string | null;
  margin: number;
  type: "RUNS" | "WICKETS" | "TIE";
  text: string;
} | null = null;

if (match.status === "COMPLETED") {
  const [firstInnings, secondInnings] = await Promise.all([
    prisma.ball.findMany({
      where: { matchId: match.id, innings: 1 },
      select: { totalRuns: true, isWicket: true },
    }),
    prisma.ball.findMany({
      where: { matchId: match.id, innings: 2 },
      select: { totalRuns: true, isWicket: true },
    }),
  ]);

  const firstRuns = firstInnings.reduce((sum, ball) => sum + ball.totalRuns, 0);
  const secondRuns = secondInnings.reduce((sum, ball) => sum + ball.totalRuns, 0);
  const secondWickets = secondInnings.filter((ball) => ball.isWicket).length;

  if (firstRuns === secondRuns) {
    result = { winner: null, margin: 0, type: "TIE", text: "Match tied" };
  } else if (secondRuns > firstRuns) {
    const remaining = 10 - secondWickets;
    result = {
      winner: match.awayTeam,
      margin: remaining,
      type: "WICKETS",
      text: `${match.awayTeam} won by ${remaining} wickets`,
    };
  } else {
    const margin = firstRuns - secondRuns;
    result = {
      winner: match.homeTeam,
      margin,
      type: "RUNS",
      text: `${match.homeTeam} won by ${margin} runs`,
    };
  }
}
return {
          ...match,
          result,
          score: {
            runs,
            wickets,
            legalBalls,
            overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
            runRate:
              legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0,
          },
        };
      }),
    );

    return res.json({ matches: results });
  } catch (error) {
    console.error("Failed to fetch matches:", error);
    return res.status(500).json({ message: "Failed to fetch matches" });
  }
});

// GET /api/matches/:id/innings-summary?innings=1
router.get("/:id/innings-summary", async (req, res) => {
  try {
    const matchId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    const match = await prisma.match.findUnique({
      where: { id: matchId },
    });

    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const inningsValue = req.query.innings ?? String(match.currentInnings);

    if (typeof inningsValue !== "string") {
      return res.status(400).json({ message: "Invalid innings number" });
    }

    const innings = Number(inningsValue);

    if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
      return res.status(400).json({ message: "Invalid innings number" });
    }

    const balls = await prisma.ball.findMany({
      where: { matchId, innings },
      orderBy: { seq: "asc" },
    });

    if (balls.length === 0) {
      return res.status(404).json({
        message: "No deliveries found for this innings",
      });
    }

    const legalBalls = balls.filter((ball) => ball.isLegal).length;
    const wickets = balls.filter((ball) => ball.isWicket).length;
    const maxOvers = match.format === "ODI" ? 50 : 20;

    const inningsCompleted =
      match.status === "COMPLETED" ||
      match.currentInnings > innings ||
      legalBalls >= maxOvers * 6 ||
      wickets >= 10;

    if (!inningsCompleted) {
      return res.status(409).json({
        message: "The innings is still in progress. Summary is available after completion.",
      });
    }

    const result = await generateInningsSummary(
      {
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        format: match.format,
      },
      innings,
      balls,
    );

    const totalRuns = balls.reduce((sum, ball) => sum + ball.totalRuns, 0);

    return res.json({
      matchId,
      innings,
      score: `${totalRuns}/${wickets}`,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      ...result,
    });
  } catch (error) {
    console.error("Failed to generate innings summary:", error);

    return res.status(500).json({
      message: "Failed to generate innings summary",
    });
  }
});
// GET /api/matches/:id/scorecard
router.get("/:id/scorecard", async (req, res) => {
  try {
    const matchId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    const match = await prisma.match.findUnique({
      where: { id: matchId },
    });

    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const innings = Number(req.query.innings ?? match.currentInnings);

    if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
      return res.status(400).json({ message: "Invalid innings number" });
    }

    const balls = await prisma.ball.findMany({
      where: { matchId, innings },
      orderBy: { seq: "asc" },
    });

    const battingMap = new Map<
      string,
      {
        batter: string;
        runs: number;
        balls: number;
        fours: number;
        sixes: number;
        isOut: boolean;
      }
    >();

    const bowlingMap = new Map<
      string,
      {
        bowler: string;
        legalBalls: number;
        runs: number;
        wickets: number;
        overRuns: Map<number, number>;
      }
    >();

    for (const ball of balls) {
      const batterName = ball.batter || "Unknown Batter";
      const bowlerName = ball.bowler || "Unknown Bowler";

      const batter = battingMap.get(batterName) ?? {
        batter: batterName,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
      };

      batter.runs += ball.batRuns;

      // Wides are not counted as balls faced. No-balls are.
      if (ball.extraType !== "WIDE") {
        batter.balls += 1;
      }

      if (ball.batRuns === 4) batter.fours += 1;
      if (ball.batRuns === 6) batter.sixes += 1;
      if (ball.isWicket) batter.isOut = true;

      battingMap.set(batterName, batter);

      const bowler = bowlingMap.get(bowlerName) ?? {
        bowler: bowlerName,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        overRuns: new Map<number, number>(),
      };

      if (ball.isLegal) bowler.legalBalls += 1;

      // All currently simulated runs are charged to the bowler.
      bowler.runs += ball.totalRuns;

      if (ball.isWicket) bowler.wickets += 1;

      bowler.overRuns.set(
        ball.overNumber,
        (bowler.overRuns.get(ball.overNumber) ?? 0) + ball.totalRuns,
      );

      bowlingMap.set(bowlerName, bowler);
    }

    const batting = Array.from(battingMap.values()).map((player) => ({
      ...player,
      strikeRate:
        player.balls > 0
          ? Number(((player.runs * 100) / player.balls).toFixed(2))
          : 0,
    }));

    const bowling = Array.from(bowlingMap.values()).map((player) => ({
      bowler: player.bowler,
      overs: `${Math.floor(player.legalBalls / 6)}.${player.legalBalls % 6}`,
      legalBalls: player.legalBalls,
      maidens: Array.from(player.overRuns.values()).filter((runs) => runs === 0)
        .length,
      runs: player.runs,
      wickets: player.wickets,
      economy:
        player.legalBalls > 0
          ? Number(((player.runs * 6) / player.legalBalls).toFixed(2))
          : 0,
    }));

    const totalRuns = balls.reduce((sum, ball) => sum + ball.totalRuns, 0);
    const wickets = balls.filter((ball) => ball.isWicket).length;
    const legalBalls = balls.filter((ball) => ball.isLegal).length;

    return res.json({
      matchId,
      format: match.format,
      innings,
      batting,
      bowling,
      total: {
        runs: totalRuns,
        wickets,
        legalBalls,
        overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
        runRate:
          legalBalls > 0
            ? Number(((totalRuns * 6) / legalBalls).toFixed(2))
            : 0,
      },
    });
  } catch (error) {
    console.error("Failed to fetch scorecard:", error);
    return res.status(500).json({ message: "Failed to fetch scorecard" });
  }
});

// GET /api/matches/:id/commentary
router.get("/:id/commentary", async (req, res) => {
  try {
    const matchId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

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
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    const commentaries = await prisma.commentary.findMany({
      where: {
        matchId,
        ball: {
          seq: { gt: since },
        },
      },
      include: {
        ball: {
          select: {
            seq: true,
            innings: true,
            overNumber: true,
            ballInOver: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
      take: 50,
    });

    return res.json({ commentaries });
  } catch (error) {
    console.error("Failed to fetch commentary:", error);

    return res.status(500).json({
      message: "Failed to fetch commentary",
    });
  }
});


// POST /api/matches/:id/format
// Admin can select T20 or ODI.
router.post(
  "/:id/format",
  authenticate,
  requireRole("ADMIN"),
  async (req, res) => {
    try {
      const validation = formatSchema.safeParse(req.body);

      if (!validation.success) {
        return res.status(400).json({
          message: "Format must be T20 or ODI",
        });
      }

      const matchId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      const match = await prisma.match.findUnique({
        where: { id: matchId },
      });

      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      if (matchId === "demo" && match.lastSeq > 0) {
        return res.status(409).json({
          message: "Reset the demo match before changing its format",
        });
      }

      const updated = await prisma.match.update({
        where: { id: matchId },
        data: { format: validation.data.format },
      });

      return res.json({
        message: `Match format changed to ${updated.format}`,
        match: updated,
      });
    } catch (error) {
      console.error("Failed to update match format:", error);
      return res.status(500).json({
        message: "Failed to update match format",
      });
    }
  },
);


// POST /api/matches/:id/reset
// Safely reset demo match data without deleting users or chat messages.
router.post(
  "/:id/reset",
  authenticate,
  requireRole("ADMIN"),
  async (req, res) => {
    let simulatorPaused = false;

    try {
      const matchId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      if (matchId !== "demo") {
        return res.status(400).json({
          message: "Only the demo match can be reset through this endpoint",
        });
      }

      const validation = formatSchema.partial().safeParse(req.body ?? {});

      if (!validation.success) {
        return res.status(400).json({
          message: "Format must be T20 or ODI",
        });
      }

      const match = await prisma.match.findUnique({
        where: { id: matchId },
      });

      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const format = validation.data.format ?? match.format;

      // Stop future deliveries and wait for any active delivery to finish.
      await pauseBallSimulator();
      simulatorPaused = true;

      const resetMatch = await prisma.$transaction(async (tx) => {
        await tx.prediction.deleteMany({
          where: { matchId },
        });

        // Commentary is deleted automatically through the Ball cascade.
        await tx.ball.deleteMany({
          where: { matchId },
        });

        return tx.match.update({
          where: { id: matchId },
          data: {
            format,
            status: "LIVE",
            currentInnings: 1,
            currentOverNumber: 1,
            currentBallInOver: 0,
            lastSeq: 0,
          },
        });
      });

      // Restart only after the reset transaction succeeds.
      startBallSimulator();
      simulatorPaused = false;

      return res.json({
        message: `Demo match reset successfully as ${format}`,
        match: resetMatch,
        preserved: ["users", "chat messages"],
      });
    } catch (error) {
      console.error("Failed to reset demo match:", error);

      // Do not leave the simulator stopped if the reset fails.
      if (simulatorPaused) {
        startBallSimulator();
      }

      return res.status(500).json({
        message: "Failed to reset demo match",
      });
    }
  },
);


// GET /api/matches/:id/balls?since=0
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
      where: { id: matchId },
    });

    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const balls = await prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: "asc" },
    });

    return res.json({ balls });
  } catch (error) {
    console.error("Failed to fetch balls:", error);
    return res.status(500).json({ message: "Failed to fetch balls" });
  }
});

// GET /api/matches/:id/leaderboard
router.get("/:id/leaderboard", async (req, res) => {
  try {
    const matchId = req.params.id;

    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const predictions = await prisma.prediction.findMany({
      where: { matchId, isSettled: true },
      select: {
        userId: true,
        points: true,
        user: { select: { name: true } },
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

    return res.json({ matchId, leaderboard });
  } catch (error) {
    console.error("Failed to fetch leaderboard:", error);
    return res.status(500).json({
      message: "Failed to fetch leaderboard",
    });
  }
});

export default router;
