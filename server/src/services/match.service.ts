import { prisma } from "../config/prisma";

// Create the demo match only when it does not already exist.
// Never reset a completed match during server startup.
export async function ensureDemoMatch() {
  const match = await prisma.match.upsert({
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

  console.log(
    `Demo match ready: ${match.homeTeam} vs ${match.awayTeam} | ` +
      `${match.format} | ${match.status} | Innings ${match.currentInnings}`,
  );

  return match;
}

// Restart the existing demo match once it has been completed
// for at least 60 seconds. A PostgreSQL advisory lock prevents
// simultaneous requests from resetting it more than once.
export async function restartCompletedDemoMatchIfEligible() {
  const currentMatch = await prisma.match.findUnique({
    where: { id: "demo" },
  });

  if (!currentMatch || currentMatch.status !== "COMPLETED") {
    return null;
  }

  if (Date.now() - currentMatch.updatedAt.getTime() < 60_000) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(20261226, 1)
    `;

    const match = await tx.match.findUnique({
      where: { id: "demo" },
    });

    if (!match || match.status !== "COMPLETED") {
      return null;
    }

    const elapsedMs = Date.now() - match.updatedAt.getTime();

    if (elapsedMs < 60_000) {
      return null;
    }

    console.log(
      `Completed demo match has been waiting ${Math.floor(elapsedMs / 1000)} seconds. Starting next match...`,
    );

    await tx.prediction.deleteMany({
      where: { matchId: "demo" },
    });

    await tx.ball.deleteMany({
      where: { matchId: "demo" },
    });

    const restartedMatch = await tx.match.update({
      where: { id: "demo" },
      data: {
        status: "LIVE",
        currentInnings: 1,
        currentOverNumber: 1,
        currentBallInOver: 0,
        lastSeq: 0,
      },
    });

    console.log("Next demo match started successfully.");

    return restartedMatch;
  });
}
