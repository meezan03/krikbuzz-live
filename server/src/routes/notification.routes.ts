import { Router, Response } from "express";
import { z } from "zod";
import { authenticate, AuthRequest } from "../middleware/auth.middleware";
import {
  getVapidPublicKey,
  savePushSubscription,
  removePushSubscription,
} from "../services/push-notification.service";

const router = Router();

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url(),
});

// GET /api/notifications/vapid-public-key
router.get("/vapid-public-key", (_req, res) => {
  const publicKey = getVapidPublicKey();

  if (!publicKey) {
    return res.status(503).json({
      message: "Push notifications are not configured",
    });
  }

  return res.json({ publicKey });
});

// POST /api/notifications/subscribe
router.post(
  "/subscribe",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    const parsed = subscribeSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid push subscription",
      });
    }

    try {
      await savePushSubscription(req.user!.id, parsed.data);

      return res.status(201).json({
        message: "Push notifications enabled",
      });
    } catch (error) {
      console.error("Push subscription error:", error);

      return res.status(500).json({
        message: "Unable to save push subscription",
      });
    }
  },
);

// POST /api/notifications/unsubscribe
router.post(
  "/unsubscribe",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    const parsed = unsubscribeSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid push subscription endpoint",
      });
    }

    try {
      await removePushSubscription(req.user!.id, parsed.data.endpoint);

      return res.json({
        message: "Push notifications disabled",
      });
    } catch (error) {
      console.error("Push unsubscribe error:", error);

      return res.status(500).json({
        message: "Unable to remove push subscription",
      });
    }
  },
);

export default router;
