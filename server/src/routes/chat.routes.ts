import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate, AuthRequest } from "../middleware/auth.middleware";
import {
  moderateMessage,
  answerMatchQuestion,
} from "../services/chat.service";
import { broadcastChatMessage } from "../services/websocket.service";

const router = Router();

const chatSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

const askSchema = z.object({
  question: z.string().trim().min(1).max(500),
});

// Track each user's recent message timestamps.
const messageTimestamps = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const windowMs = 10_000;

  const recentMessages = (messageTimestamps.get(userId) ?? []).filter(
    (timestamp) => now - timestamp < windowMs,
  );

  if (recentMessages.length >= 5) {
    messageTimestamps.set(userId, recentMessages);
    return true;
  }

  recentMessages.push(now);
  messageTimestamps.set(userId, recentMessages);

  return false;
}

// POST /api/matches/:id/chat
router.post("/:id/chat", authenticate, async (req: AuthRequest, res) => {
  try {
    const matchId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const validation = chatSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid chat message",
        errors: validation.error.flatten(),
      });
    }

    if (!req.user) {
      return res.status(401).json({
        message: "Authentication required",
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

    if (isRateLimited(req.user.id)) {
      return res.status(429).json({
        message: "Rate limit exceeded. Maximum 5 messages per 10 seconds.",
      });
    }

    const text = validation.data.text;

    // Moderate the message before storing or broadcasting it.
    const moderation = await moderateMessage(text);

    if (!moderation.allowed) {
      return res.status(422).json({
        message: "Message blocked by AI moderation",
        reason: moderation.reason,
      });
    }

    const savedMessage = await prisma.chatMessage.create({
      data: {
        userId: req.user.id,
        matchId,
        text,
      },
      select: {
        id: true,
        matchId: true,
        text: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // Broadcast only approved and saved messages.
    broadcastChatMessage(savedMessage);

    return res.status(201).json({
      message: "Chat message sent successfully",
      chatMessage: savedMessage,
    });
  } catch (error) {
    console.error("Chat message failed:", error);

    return res.status(503).json({
      message: "Chat service temporarily unavailable",
    });
  }
});


// POST /api/matches/:id/ask
router.post("/:id/ask", authenticate, async (req: AuthRequest, res) => {
  try {
    const matchId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    const validation = askSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid question",
        errors: validation.error.flatten(),
      });
    }

    const match = await prisma.match.findUnique({
      where: { id: matchId },
    });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    // Fetch verified deliveries from the current innings.
    const balls = await prisma.ball.findMany({
      where: {
        matchId,
        innings: match.currentInnings,
      },
      select: {
        totalRuns: true,
        isLegal: true,
        isWicket: true,
      },
    });

    // Calculate statistics using stored database records.
    const runs = balls.reduce(
      (total, ball) => total + ball.totalRuns,
      0,
    );

    const wickets = balls.filter(
      (ball) => ball.isWicket,
    ).length;

    const legalBalls = balls.filter(
      (ball) => ball.isLegal,
    ).length;

    const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

    const runRate =
      legalBalls > 0
        ? Number(((runs * 6) / legalBalls).toFixed(2))
        : 0;

    const matchContext = {
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      status: match.status,
      innings: match.currentInnings,
      runs,
      wickets,
      legalBalls,
      overs,
      runRate,
      totalDeliveries: balls.length,
      lastSeq: match.lastSeq,
    };

    const answer = await answerMatchQuestion(
      validation.data.question,
      matchContext,
    );

    return res.status(200).json({
      answer,
    });
  } catch (error) {
    console.error("Ask Match failed:", error);

    return res.status(503).json({
      message: "Ask Match service temporarily unavailable",
    });
  }
});

export default router;
