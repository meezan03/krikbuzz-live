import { prisma } from "../config/prisma";

// Create the demo match if it does not already exist.
export async function ensureDemoMatch() {
  const match = await prisma.match.upsert({
    where: {
      id: "demo",
    },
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
      `${match.format} | Innings ${match.currentInnings}`,
  );

  return match;
}
