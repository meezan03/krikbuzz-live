import * as webpush from "web-push";
import { prisma } from "../config/prisma";

const publicKey = process.env.VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
const subject = process.env.VAPID_SUBJECT;

const configured = Boolean(publicKey && privateKey && subject);

if (configured) {
  webpush.setVapidDetails(subject!, publicKey!, privateKey!);
}

export function getVapidPublicKey(): string | null {
  return publicKey || null;
}

export async function savePushSubscription(
  userId: string,
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
) {
  return prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    update: {
      userId,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    create: {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  });
}

export async function removePushSubscription(
  userId: string,
  endpoint: string,
) {
  return prisma.pushSubscription.deleteMany({
    where: { userId, endpoint },
  });
}

export async function sendWicketNotification(ball: {
  matchId: string;
  innings: number;
  overNumber: number;
  ballInOver: number;
  wicketType: string | null;
}) {
  if (!configured) {
    return;
  }

  const subscriptions = await prisma.pushSubscription.findMany();

  const payload = JSON.stringify({
    title: "WICKET! 🏏",
    body: `A wicket has fallen in ${ball.matchId}! Innings ${ball.innings}, over ${ball.overNumber}.${ball.ballInOver}.`,
    url: "/",
  });

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          payload,
        );
      } catch (error: any) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await prisma.pushSubscription.delete({
            where: { id: subscription.id },
          });
        } else {
          console.error("Push notification failed:", error.message);
        }
      }
    }),
  );
}
