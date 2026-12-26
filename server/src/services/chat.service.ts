import { prisma } from "../config/prisma";
const apiKey = process.env.GEMINI_API_KEY;

// Load the Gemini SDK dynamically to support the CommonJS backend.
async function createAIClient() {
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey });
}

let aiClient: Awaited<ReturnType<typeof createAIClient>> | null = null;

interface ModerationResult {
  allowed: boolean;
  reason: string;
}

export async function moderateMessage(
  message: string,
): Promise<ModerationResult> {
  if (!aiClient) {
    aiClient = await createAIClient();
  }

  const response = await aiClient.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `
You are a chat moderation system for a live cricket application.

Check the following user message.

Block messages containing:
- Personal abuse or targeted harassment.
- Hate speech or discriminatory attacks.
- Threats or encouragement of violence.
- Sexually explicit harassment.

Allow:
- Normal cricket discussions.
- Friendly banter and harmless jokes.
- Criticism of players, teams, and match performance.
- Ordinary disagreement.

Return only valid JSON in this exact format:
{"allowed":true,"reason":"Brief explanation"}

If the message violates the rules, set allowed to false.

User message:
${JSON.stringify(message)}
`,
  });

  const resultText = response.text?.trim();

  if (!resultText) {
    throw new Error("Gemini returned an empty moderation response.");
  }

  const result = JSON.parse(resultText) as ModerationResult;

  if (
    typeof result.allowed !== "boolean" ||
    typeof result.reason !== "string"
  ) {
    throw new Error("Invalid moderation response from Gemini.");
  }

  return result;
}

interface MatchContext {
  homeTeam: string;
  awayTeam: string;
  status: string;
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  totalDeliveries: number;
  lastSeq: number;
}

export async function answerMatchQuestion(
  question: string,
  matchContext: MatchContext,
): Promise<string> {
  if (!aiClient) {
    aiClient = await createAIClient();
  }

  const response = await aiClient.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `
You are Krikbuzz Live, a cricket match assistant.

Answer the user's question using ONLY the supplied match data.

Rules:
- Never invent scores, players, statistics, or events.
- Do not use external knowledge to fill missing match information.
- If the requested information is unavailable, clearly say:
  "Sorry, this information is not available in the current match data."
- Explain calculations only when supported by the supplied data.
- Keep answers concise and easy to understand.

Verified match data:
${JSON.stringify(matchContext)}

User question:
${JSON.stringify(question)}

Return only the answer text.
`,
  });

  const answer = response.text?.trim();

  if (!answer) {
    throw new Error("Gemini returned an empty answer.");
  }

  return answer;
}

interface BallCommentaryInput {
  id: string;
  matchId: string;
  seq: number;
  innings: number;
  overNumber: number;
  ballInOver: number;
  batter: string | null;
  bowler: string | null;
  batRuns: number;
  extraRuns: number;
  totalRuns: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

// Queue commentary requests without delaying live match updates.
const commentaryQueue: BallCommentaryInput[] = [];
let commentaryQueueRunning = false;
let geminiCommentaryDisabled = !apiKey;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createFallbackCommentary(ball: BallCommentaryInput): string {
  const batter = ball.batter || "The batter";
  const bowler = ball.bowler || "The bowler";

  if (ball.isWicket) {
    return `WICKET! ${batter} is dismissed by ${bowler}. ${ball.totalRuns} run(s) from the delivery.`;
  }

  if (ball.extraType === "WIDE") {
    return `${bowler} bowls a wide. ${ball.totalRuns} extra run(s) added to the total.`;
  }

  if (ball.extraType === "NO_BALL") {
    return `${bowler} delivers a no-ball. ${ball.totalRuns} run(s) added to the total.`;
  }

  if (ball.batRuns === 6) {
    return `SIX! ${batter} launches ${bowler}'s delivery over the boundary.`;
  }

  if (ball.batRuns === 4) {
    return `FOUR! ${batter} finds the boundary against ${bowler}.`;
  }

  if (ball.totalRuns === 0) {
    return `${bowler} keeps it tight. No runs from ${batter}'s delivery.`;
  }

  return `${batter} collects ${ball.totalRuns} run(s) off ${bowler}.`;
}

async function saveBallCommentary(
  ball: BallCommentaryInput,
  commentary: string,
  source: "GEMINI" | "LOCAL",
): Promise<void> {
  await prisma.commentary.upsert({
    where: { ballId: ball.id },
    update: { text: commentary, source },
    create: {
      matchId: ball.matchId,
      ballId: ball.id,
      text: commentary,
      source,
    },
  });
}

async function processCommentaryQueue(): Promise<void> {
  if (commentaryQueueRunning) return;

  commentaryQueueRunning = true;

  try {
    while (commentaryQueue.length > 0) {
      const ball = commentaryQueue.shift();
      if (!ball) continue;

      try {
        let commentary = "";
        let commentarySource: "GEMINI" | "LOCAL" = "LOCAL";

        const commentaryContext = {
          innings: ball.innings,
          batter: ball.batter,
          bowler: ball.bowler,
          batRuns: ball.batRuns,
          extraRuns: ball.extraRuns,
          totalRuns: ball.totalRuns,
          extraType: ball.extraType,
          isLegal: ball.isLegal,
          isWicket: ball.isWicket,
          wicketType: ball.wicketType,
        };

        if (!geminiCommentaryDisabled) {
          try {
            if (!aiClient) {
              aiClient = await createAIClient();
            }

            const response = await aiClient.models.generateContent({
              model: "gemini-3.5-flash-lite",
              contents: `
You are a professional live cricket commentator for Krikbuzz Live.
Write one short, natural commentary sentence for this delivery.

Use ONLY these verified details:
${JSON.stringify(commentaryContext)}

Do not mention over numbers, ball numbers, or delivery positions.
The application displays the verified delivery position separately.
Do not invent players, events, or match situations.
Mention runs, wickets, wides, and no-balls accurately.
Return only the commentary sentence.
`,
            });

            commentary = response.text?.trim() || "";

            if (!commentary) {
              throw new Error("Gemini returned empty ball commentary.");
            }

            commentarySource = "GEMINI";
          } catch (error) {
            const errorMessage =
              error instanceof Error
                ? `${error.name}: ${error.message}`
                : String(error);

            const isRateLimited =
              /429|RESOURCE_EXHAUSTED|QUOTA_EXCEEDED|rate.?limit|quota/i.test(
                errorMessage,
              );

            geminiCommentaryDisabled = true;

            console.warn(
              isRateLimited
                ? "Gemini commentary quota/rate limit reached. Switching to local commentary."
                : "Gemini commentary unavailable. Switching to local commentary.",
              errorMessage,
            );
          }
        }

        if (!commentary) {
          commentary = createFallbackCommentary(ball);
        }

        try {
          await saveBallCommentary(ball, commentary, commentarySource);
          console.log(`Commentary saved for ball #${ball.seq}`);
        } catch (error) {
          console.error(
            `Unable to save commentary for ball #${ball.seq}:`,
            error,
          );
        }
      } catch (error) {
        // One malformed delivery or unexpected error must not kill the queue.
        console.error(
          `Commentary processing failed for ball #${ball.seq}:`,
          error,
        );
      }

      if (commentaryQueue.length > 0) {
        await wait(1000);
      }
    }
  } finally {
    commentaryQueueRunning = false;

    if (commentaryQueue.length > 0) {
      void processCommentaryQueue().catch((error) => {
        console.error("Commentary queue restart failed:", error);
      });
    }
  }
}
// Enqueue commentary without delaying live match updates.
export async function generateBallCommentary(
  ball: BallCommentaryInput,
): Promise<void> {
  commentaryQueue.push(ball);
  void processCommentaryQueue();
}

interface InningsSummaryBall {
  seq: number;
  overNumber: number;
  ballInOver: number;
  batter: string | null;
  bowler: string | null;
  batRuns: number;
  totalRuns: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

export async function generateInningsSummary(
  match: { homeTeam: string; awayTeam: string; format: string },
  innings: number,
  balls: InningsSummaryBall[],
): Promise<{ summary: string; highlights: string[] }> {
  if (balls.length === 0) {
    throw new Error("No deliveries are available for this innings.");
  }

  if (!aiClient) {
    aiClient = await createAIClient();
  }

  const totalRuns = balls.reduce((sum, ball) => sum + ball.totalRuns, 0);
  const wickets = balls.filter((ball) => ball.isWicket).length;
  const legalBalls = balls.filter((ball) => ball.isLegal).length;
  const fours = balls.filter((ball) => ball.batRuns === 4).length;
  const sixes = balls.filter((ball) => ball.batRuns === 6).length;

  const overMap = new Map<number, { runs: number; wickets: number }>();

  for (const ball of balls) {
    const current = overMap.get(ball.overNumber) ?? { runs: 0, wickets: 0 };
    current.runs += ball.totalRuns;
    if (ball.isWicket) current.wickets += 1;
    overMap.set(ball.overNumber, current);
  }

  const overs = Array.from(overMap.entries()).map(([over, stats]) => ({
    over,
    runs: stats.runs,
    wickets: stats.wickets,
  }));

  const notableDeliveries = balls
    .filter((ball) => ball.isWicket || ball.batRuns === 4 || ball.batRuns === 6)
    .map((ball) => ({
      over: `${ball.overNumber - 1}.${ball.ballInOver}`,
      batter: ball.batter,
      bowler: ball.bowler,
      batRuns: ball.batRuns,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
    }));

  const verifiedData = {
    teams: [match.homeTeam, match.awayTeam],
    format: match.format,
    innings,
    score: `${totalRuns}/${wickets}`,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls > 0
      ? Number(((totalRuns * 6) / legalBalls).toFixed(2))
      : 0,
    boundaries: { fours, sixes },
    overBreakdown: overs,
    notableDeliveries,
  };

  const response = await aiClient.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `
You are a cricket match analyst for Krikbuzz Live.

Create an innings summary using ONLY the verified data below.

Return valid JSON in exactly this format:
{
  "summary": "A concise 2-3 sentence innings summary.",
  "highlights": [
    "First important highlight.",
    "Second important highlight.",
    "Third important highlight."
  ]
}

Rules:
- Return exactly 3 highlights.
- Use only facts present in the supplied data.
- Do not invent player names, partnerships, match events, or statistics.
- Mention a player by name only if that name appears in the supplied data.
- Do not claim a team won or lost based on this innings alone.
- Keep each highlight to one concise sentence.
- If there is not enough information for a particular type of highlight, describe another verified scoring or wicket event.
- Return JSON only, without Markdown fences.

Verified innings data:
${JSON.stringify(verifiedData)}
`,
  });

  const responseText = response.text?.trim();

  if (!responseText) {
    throw new Error("Gemini returned an empty innings summary.");
  }

  const cleanedText = responseText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const result = JSON.parse(cleanedText) as {
    summary?: unknown;
    highlights?: unknown;
  };

  if (
    typeof result.summary !== "string" ||
    !Array.isArray(result.highlights) ||
    result.highlights.length !== 3 ||
    !result.highlights.every(
      (highlight) => typeof highlight === "string" && highlight.trim().length > 0,
    )
  ) {
    throw new Error("Gemini returned an invalid innings summary.");
  }

  return {
    summary: result.summary,
    highlights: result.highlights,
  };
}
