import { prisma } from "../config/prisma";

export type PredictionBucket = "ZERO_TO_FIVE" | "SIX_TO_TEN" | "ELEVEN_PLUS";

function getRunBucket(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) return "ZERO_TO_FIVE";
  if (totalRuns <= 10) return "SIX_TO_TEN";
  return "ELEVEN_PLUS";
}

// Settle predictions for a completed over.
export async function settleOverPredictions(
  matchId: string,
  innings: number,
  overNumber: number,
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.ball.aggregate({
      where: {
        matchId,
        innings,
        overNumber,
      },
      _sum: { totalRuns: true },
    });

    const totalRuns = result._sum.totalRuns ?? 0;
    const actualBucket = getRunBucket(totalRuns);

    const predictions = await tx.prediction.findMany({
      where: {
        matchId,
        innings,
        overNumber,
        isSettled: false,
      },
    });

    for (const prediction of predictions) {
      await tx.prediction.update({
        where: { id: prediction.id },
        data: {
          points: prediction.bucket === actualBucket ? 10 : 0,
          isSettled: true,
        },
      });
    }

    console.log(
      `Predictions settled: ${matchId} | ` +
        `Innings ${innings} | Over ${overNumber} | ` +
        `Runs ${totalRuns} | Correct bucket ${actualBucket}`,
    );

    return {
      totalRuns,
      actualBucket,
      settledCount: predictions.length,
    };
  });
}

// Settle predictions for overs that were never played.
// These predictions receive zero points.
export async function settleRemainingInningsPredictions(
  matchId: string,
  innings: number,
) {
  const result = await prisma.prediction.updateMany({
    where: {
      matchId,
      innings,
      isSettled: false,
    },
    data: {
      points: 0,
      isSettled: true,
    },
  });

  console.log(
    `Remaining innings predictions settled: ${matchId} | ` +
      `Innings ${innings} | Count ${result.count}`,
  );

  return result.count;
}
