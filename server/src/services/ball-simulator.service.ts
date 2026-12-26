import { prisma } from "../config/prisma";
import { broadcastBall } from "./websocket.service";
import {
  settleOverPredictions,
  settleRemainingInningsPredictions,
} from "./prediction.service";
import { generateBallCommentary } from "./chat.service";
import { sendWicketNotification } from "./push-notification.service";

// T20 has 20 overs; ODI has 50 overs.
function getMaxOvers(format: "T20" | "ODI"): number {
  return format === "ODI" ? 50 : 20;
}

function generateBatRuns(): number {
  const random = Math.random();

  if (random < 0.3) return 0;
  if (random < 0.65) return 1;
  if (random < 0.78) return 2;
  if (random < 0.81) return 3;
  if (random < 0.95) return 4;

  return 6;
}

interface SimulationResult {
  ball: Awaited<ReturnType<typeof prisma.ball.create>>;
  overCompleted: boolean;
  inningsEnded: boolean;
  matchCompleted: boolean;
}

export async function simulateNextBall(): Promise<SimulationResult | null> {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: "demo" },
    });

    if (!match || match.status !== "LIVE") {
      return null;
    }

    const maxOvers = getMaxOvers(match.format);
    const innings = match.currentInnings;

    const wicketsBefore = await tx.ball.count({
      where: {
        matchId: match.id,
        innings,
        isWicket: true,
      },
    });

    if (wicketsBefore >= 10) {
      return null;
    }

    // Reconstruct the active batters from this innings' previous deliveries.
    const previousBalls = await tx.ball.findMany({
      where: { matchId: match.id, innings },
      orderBy: { seq: "asc" },
      select: {
        batRuns: true,
        extraType: true,
        isLegal: true,
        isWicket: true,
      },
    });

    let strikerNumber = 1;
    let nonStrikerNumber = 2;
    let nextBatterNumber = 3;
    let legalBallsInOver = 0;

    const swapStrike = () => {
      const previousStriker = strikerNumber;
      strikerNumber = nonStrikerNumber;
      nonStrikerNumber = previousStriker;
    };

    for (const previousBall of previousBalls) {
      if (previousBall.isWicket) {
        strikerNumber = nextBatterNumber;
        nextBatterNumber += 1;
      } else {
        const completedRuns =
          previousBall.extraType === "WIDE" ? 0 : previousBall.batRuns;

        if (completedRuns % 2 === 1) {
          swapStrike();
        }
      }

      if (previousBall.isLegal) {
        legalBallsInOver += 1;

        if (legalBallsInOver === 6) {
          swapStrike();
          legalBallsInOver = 0;
        }
      }
    }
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

    const isWicket = isLegal && wicketsBefore < 10 && Math.random() < 0.035;

    const totalRuns = batRuns + extraRuns;
    const nextSeq = match.lastSeq + 1;
    const ballInOver = match.currentBallInOver + 1;

    const bowlersPerInnings = match.format === "ODI" ? 10 : 5;
    const bowlerNumber =
      ((match.currentOverNumber - 1) % bowlersPerInnings) + 1;
    const ball = await tx.ball.create({
      data: {
        matchId: match.id,
        seq: nextSeq,
        innings,
        overNumber: match.currentOverNumber,
        ballInOver,
        batter: `Demo Batter ${strikerNumber}`,
        bowler: `Demo Bowler ${bowlerNumber}`,
        batRuns,
        extraRuns,
        totalRuns,
        extraType,
        isLegal,
        isWicket,
        wicketType: isWicket ? "BOWLED" : null,
      },
    });

    let nextOver = match.currentOverNumber;
    let nextBall = match.currentBallInOver;

    if (isLegal) {
      nextBall += 1;

      if (nextBall === 6) {
        nextOver += 1;
        nextBall = 0;
      }
    }

    const [inningsScore, wickets, legalBalls] = await Promise.all([
      tx.ball.aggregate({
        where: { matchId: match.id, innings },
        _sum: { totalRuns: true },
      }),
      tx.ball.count({
        where: { matchId: match.id, innings, isWicket: true },
      }),
      tx.ball.count({
        where: { matchId: match.id, innings, isLegal: true },
      }),
    ]);

    const totalInningsRuns = inningsScore._sum.totalRuns ?? 0;

    const firstInningsScore =
      innings === 2
        ? await tx.ball.aggregate({
            where: { matchId: match.id, innings: 1 },
            _sum: { totalRuns: true },
          })
        : null;

    const target = (firstInningsScore?._sum.totalRuns ?? 0) + 1;

    const reachedTarget = innings === 2 && totalInningsRuns >= target;
    const allOut = wickets >= 10;
    const oversFinished = legalBalls >= maxOvers * 6;

    const inningsEnded = reachedTarget || allOut || oversFinished;
    const overCompleted = isLegal && ballInOver === 6;

    let matchCompleted = false;

    if (inningsEnded && innings === 2) {
      matchCompleted = true;

      await tx.match.update({
        where: { id: match.id },
        data: {
          status: "COMPLETED",
          lastSeq: nextSeq,
          currentOverNumber: nextOver,
          currentBallInOver: nextBall,
        },
      });
    } else if (inningsEnded && innings === 1) {
      await tx.match.update({
        where: { id: match.id },
        data: {
          currentInnings: 2,
          currentOverNumber: 1,
          currentBallInOver: 0,
          lastSeq: nextSeq,
        },
      });
    } else {
      await tx.match.update({
        where: { id: match.id },
        data: {
          lastSeq: nextSeq,
          currentOverNumber: nextOver,
          currentBallInOver: nextBall,
        },
      });
    }

    return {
      ball,
      overCompleted,
      inningsEnded,
      matchCompleted,
    };
  });
}

// Simulator lifecycle and in-flight tick tracking.
let simulatorTimer: NodeJS.Timeout | null = null;
let simulatorRunning = false;
let activeTick: Promise<void> | null = null;

async function simulatorTick(): Promise<void> {
  try {
    const result = await simulateNextBall();

    if (result) {
      const { ball, overCompleted, inningsEnded, matchCompleted } = result;

      // Broadcast only after the database transaction commits.
      broadcastBall(ball);
      if (ball.isWicket) {
        void sendWicketNotification(ball).catch((error) => {
          console.error(`Wicket push notification failed for ball #${ball.seq}:`, error);
        });
      }

      // Generate AI commentary in the background.
      void generateBallCommentary(ball).catch((error) => {
        console.error(`AI commentary failed for ball #${ball.seq}:`, error);
      });

      console.log(
        `Ball #${ball.seq}: ${ball.totalRuns} run(s) | ` +
          `Innings ${ball.innings} | ` +
          `Over ${ball.overNumber}.${ball.ballInOver}` +
          (ball.isWicket ? " | WICKET!" : ""),
      );

      if (overCompleted || inningsEnded) {
        await settleOverPredictions(
          ball.matchId,
          ball.innings,
          ball.overNumber,
        );
      }

      if (inningsEnded) {
        await settleRemainingInningsPredictions(ball.matchId, ball.innings);
      }

      if (inningsEnded && ball.innings === 1) {
        console.log("First innings completed. Second innings started.");
      }

      if (matchCompleted) {
        console.log("Match completed. Simulator stopped.");
        simulatorRunning = false;
      }
        } else {
      console.log(
        "No delivery generated. Simulator stopped. Check match status and innings state.",
      );
      simulatorRunning = false;
    }
  } catch (error) {
    console.error("Ball simulation error:", error);
  } finally {
    if (simulatorRunning) {
      simulatorTimer = setTimeout(() => {
        simulatorTimer = null;
        runSimulatorTick();
      }, 3000);
    }
  }
}

function runSimulatorTick(): void {
  if (activeTick) return;

  const tick = simulatorTick();
  activeTick = tick;

  void tick.finally(() => {
    if (activeTick === tick) {
      activeTick = null;
    }
  });
}

export function startBallSimulator(): void {
  if (simulatorRunning) return;

  simulatorRunning = true;
  console.log("Ball simulator started. New delivery every 3 seconds.");

  runSimulatorTick();
}

// Stops future ticks and waits for the current database operation to finish.
export async function pauseBallSimulator(): Promise<void> {
  simulatorRunning = false;

  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }

  if (activeTick) {
    await activeTick;
  }

  console.log("Ball simulator safely paused.");
}

export async function stopBallSimulator(): Promise<void> {
  await pauseBallSimulator();
}
