import { prisma } from "../config/prisma";
import { broadcastBall } from "./websocket.service";
import { settleOverPredictions } from "./prediction.service";

// Generate realistic batting runs.
function generateBatRuns(): number {
  const random = Math.random();

  if (random < 0.3) return 0;
  if (random < 0.65) return 1;
  if (random < 0.78) return 2;
  if (random < 0.81) return 3;
  if (random < 0.95) return 4;

  return 6;
}

// Generate and save the next delivery.
export async function simulateNextBall() {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: "demo" },
    });

    if (!match || match.status !== "LIVE") {
      return null;
    }

    // Generate extras occasionally.
    const extraRandom = Math.random();

    let extraType: string | null = null;
    let extraRuns = 0;
    let isLegal = true;
    let batRuns = generateBatRuns();

    if (extraRandom < 0.04) {
      extraType = "WIDE";
      extraRuns = 1;
      batRuns = 0;
      isLegal = false;
    } else if (extraRandom < 0.07) {
      extraType = "NO_BALL";
      extraRuns = 1;
      isLegal = false;
    }

    // Wickets can occur only on legal deliveries.
    const isWicket = isLegal && Math.random() < 0.035;

    const totalRuns = batRuns + extraRuns;
    const nextSeq = match.lastSeq + 1;

    const ball = await tx.ball.create({
      data: {
        matchId: "demo",
        seq: nextSeq,
        innings: match.currentInnings,
        overNumber: match.currentOverNumber,
        ballInOver: match.currentBallInOver + 1,
        batter: "Demo Batter",
        bowler: "Demo Bowler",
        batRuns,
        extraRuns,
        totalRuns,
        extraType,
        isLegal,
        isWicket,
        wicketType: isWicket ? "BOWLED" : null,
      },
    });

    // Update the legal-ball count.
    let nextOver = match.currentOverNumber;
    let nextBall = match.currentBallInOver;

    if (isLegal) {
      nextBall += 1;

      // Six legal balls complete one over.
      if (nextBall === 6) {
        nextOver += 1;
        nextBall = 0;
      }
    }

    await tx.match.update({
      where: { id: "demo" },
      data: {
        lastSeq: nextSeq,
        currentOverNumber: nextOver,
        currentBallInOver: nextBall,
      },
    });

    return ball;
  });
}

// Run continuously without overlapping simulator executions.
let simulatorTimer: NodeJS.Timeout | null = null;
let simulatorRunning = false;

async function simulatorTick() {
  try {
    const ball = await simulateNextBall();

    if (ball) {
      // Broadcast only after the database transaction has committed.
      broadcastBall(ball);

      console.log(
        `Ball #${ball.seq}: ${ball.totalRuns} run(s) | ` +
        `Over ${ball.overNumber}.${ball.ballInOver}` +
        (ball.isWicket ? " | WICKET!" : ""),
      );

      // Settle predictions after six legal deliveries.
      if (ball.isLegal && ball.ballInOver === 6) {
        await settleOverPredictions(
          ball.matchId,
          ball.innings,
          ball.overNumber,
        );
      }
    }
  } catch (error) {
    console.error("Ball simulation error:", error);
  }

  if (simulatorRunning) {
    simulatorTimer = setTimeout(() => {
      void simulatorTick();
    }, 3000);
  }
}

export function startBallSimulator() {
  if (simulatorRunning) {
    return;
  }

  simulatorRunning = true;
  console.log("Ball simulator started. New delivery every 3 seconds.");

  void simulatorTick();
}

export function stopBallSimulator() {
  simulatorRunning = false;

  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }

  console.log("Ball simulator stopped.");
}
