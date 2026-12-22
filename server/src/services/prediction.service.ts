import { prisma } from "../config/prisma";

// Available prediction buckets.
export type PredictionBucket = "ZERO_TO_FIVE" | "SIX_TO_TEN" | "ELEVEN_PLUS";

// Convert total over runs into a prediction bucket.
function getRunBucket(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) {
    return "ZERO_TO_FIVE";
  }

  if (totalRuns <= 10) {
    return "SIX_TO_TEN";
  }

  return "ELEVEN_PLUS";
}

// Settle predictions after an over is completed.
export async function settleOverPredictions(
  matchId: string,
  innings: number,
  overNumber: number,
) {
  return prisma.$transaction(async (tx) => {
    // Calculate total runs scored in this over.
    const result = await tx.ball.aggregate({
      where: {
        matchId,
        innings,
        overNumber,
      },
      _sum: {
        totalRuns: true,
      },
    });

    const totalRuns = result._sum.totalRuns ?? 0;

    // Find the correct prediction bucket.
    const actualBucket = getRunBucket(totalRuns);

    // Get all unsettled predictions for this over.
    const predictions = await tx.prediction.findMany({
      where: {
        matchId,
        innings,
        overNumber,
        isSettled: false,
      },
    });

    // Award 10 points for a correct prediction, otherwise 0.
    for (const prediction of predictions) {
      await tx.prediction.update({
        where: {
          id: prediction.id,
        },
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
