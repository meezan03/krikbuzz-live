import { prisma } from "../config/prisma";

// Create the demo match if it does not already exist.
// Restart a completed demo match as a fresh LIVE match.
export async function ensureDemoMatch() {
  let match = await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      homeTeam: "India",
      awayTeam: "Australia",
      status: "LIVE",
      format: "T20",
      currentInnings: 1,
      currentOverNumber: 1,
      currentBallInOver: 0,
      lastSeq: 0,
    },
  });

  if (match.status === "COMPLETED") {
    console.log("Completed demo match detected. Starting a fresh match...");

    match = await prisma.$transaction(async (tx) => {
      await tx.prediction.deleteMany({
        where: { matchId: "demo" },
      });

      await tx.ball.deleteMany({
        where: { matchId: "demo" },
      });

      return tx.match.update({
        where: { id: "demo" },
        data: {
          status: "LIVE",
          currentInnings: 1,
          currentOverNumber: 1,
          currentBallInOver: 0,
          lastSeq: 0,
        },
      });
    });
  }

  console.log(
    `Demo match ready: ${match.homeTeam} vs ${match.awayTeam} | ` +
      `${match.format} | ${match.status} | Innings ${match.currentInnings}`,
  );

  return match;
}
