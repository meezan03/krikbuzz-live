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
