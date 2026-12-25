import { prisma } from "../config/prisma";
const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error("GEMINI_API_KEY is not configured.");
}

// Load the Gemini SDK dynamically to support the CommonJS backend.
async function createAIClient() {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey: apiKey! });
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

// Queue commentary requests to respect Gemini's free-tier rate limit.
const commentaryQueue: BallCommentaryInput[] = [];
let commentaryQueueRunning = false;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processCommentaryQueue(): Promise<void> {
  if (commentaryQueueRunning) return;

  commentaryQueueRunning = true;

  try {
    while (commentaryQueue.length > 0) {
      const ball = commentaryQueue.shift();

      if (!ball) continue;

      let saved = false;

      // Retry temporary quota and availability errors.
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          if (!aiClient) {
            aiClient = await createAIClient();
          }

          const response = await aiClient.models.generateContent({
            model: "gemini-3.5-flash-lite",
            contents: `
You are a professional live cricket commentator for Krikbuzz Live.

Write one short, engaging commentary sentence for this delivery.

Use ONLY these verified delivery details:
${JSON.stringify(ball)}

Rules:
- Mention the runs scored accurately.
- Mention a wicket only if isWicket is true.
- Mention a wide or no-ball only when extraType confirms it.
- Do not invent player names, match situations, or events.
- Keep the commentary natural and concise.
- Return only the commentary sentence.
`,
          });

          const commentary = response.text?.trim();

          if (!commentary) {
            throw new Error("Gemini returned empty ball commentary.");
          }

          await prisma.commentary.upsert({
            where: { ballId: ball.id },
            update: { text: commentary },
            create: {
              matchId: ball.matchId,
              ballId: ball.id,
              text: commentary,
            },
          });

          console.log(`AI commentary saved for ball #${ball.seq}`);
          saved = true;
          break;
        } catch (error) {
          const errorMessage = String(error);
          const isRateLimited =
            errorMessage.includes("429") ||
            errorMessage.includes("RESOURCE_EXHAUSTED");

          console.error(
            `AI commentary attempt ${attempt}/3 failed for ball #${ball.seq}:`,
            errorMessage,
          );

          if (attempt < 3) {
            await wait(isRateLimited ? 40000 : 10000);
          }
        }
      }

      if (!saved) {
        console.error(
          `AI commentary skipped after 3 attempts for ball #${ball.seq}`,
        );
      }

      // Keep requests at least 5 seconds apart.
      if (commentaryQueue.length > 0) {
        await wait(5000);
      }
    }
  } finally {
    commentaryQueueRunning = false;

    // Handle a delivery added as the queue was finishing.
    if (commentaryQueue.length > 0) {
      void processCommentaryQueue();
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
