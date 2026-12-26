import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import "./App.css";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/$/, "");
const MATCH_ID = "demo";

type Match = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  status: string;
  currentInnings: number;
  currentOverNumber?: number;
  currentBallInOver?: number;
  lastSeq: number;
  result?: {
    winner: string | null;
    margin: number;
    type: "RUNS" | "WICKETS" | "TIE";
    text: string;
  } | null;
  score: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
};

type Scorecard = {
  matchId: string;
  format: "T20" | "ODI";
  innings: number;
  batting: {
    batter: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    isOut: boolean;
    strikeRate: number;
  }[];
  bowling: {
    bowler: string;
    overs: string;
    legalBalls: number;
    maidens: number;
    runs: number;
    wickets: number;
    economy: number;
  }[];
  total: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
};

type Ball = {
  id?: string;
  seq: number;
  innings?: number;
  overNumber?: number;
  ballInOver?: number;
  runs?: number;
  totalRuns?: number;
  batsmanRuns?: number;
  isWicket?: boolean;
  wicket?: boolean;
  isLegal?: boolean;
  [key: string]: unknown;
};

type CommentaryItem = {
  id: string;
  text: string;
  source: "GEMINI" | "LOCAL";
  ball: {
    seq: number;
    innings: number;
    overNumber: number;
    ballInOver: number;
  };
};

type LeaderboardPlayer = {
  rank: number;
  userId: string;
  name: string;
  points: number;
  settledPredictions: number;
};

type ChatItem = {
  id?: string;
  text: string;
  user?: { name?: string };
  name?: string;
};

type AuthMode = "login" | "signup" | null;

function getErrorMessage(data: any, fallback: string) {
  return data?.message || data?.error || fallback;
}

function getBallRuns(ball: Ball) {
  return Number(ball.totalRuns ?? ball.runs ?? ball.batsmanRuns ?? 0);
}

function getBallOver(ball: Ball) {
  return `${Math.max(0, (ball.overNumber ?? 1) - 1)}.${ball.ballInOver ?? 0}`;
}

function getBallDescription(ball: Ball) {
  const runs = getBallRuns(ball);
  const isWicket = Boolean(ball.isWicket ?? ball.wicket);

  if (isWicket) {
    return {
      text: "WICKET!",
      detail: "The batter is dismissed!",
      type: "boundary",
    };
  }

  if (runs === 6) {
    return {
      text: "SIX!",
      detail: "Massive hit! The ball sails over the boundary.",
      type: "six",
    };
  }

  if (runs === 4) {
    return {
      text: "FOUR!",
      detail: "Beautiful boundary! Four runs added.",
      type: "boundary",
    };
  }

  if (runs === 0) {
    return {
      text: "0 runs",
      detail: "No runs scored from this delivery.",
      type: "normal",
    };
  }

  return {
    text: `${runs} run${runs === 1 ? "" : "s"}`,
    detail: `${runs} run${runs === 1 ? "" : "s"} added to the scoreboard.`,
    type: "normal",
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }

  return output;
}
function App() {
  const [activeTab, setActiveTab] = useState("Live");

  const [match, setMatch] = useState<Match | null>(null);
  const [scorecards, setScorecards] = useState<Scorecard[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");

  const [deliveries, setDeliveries] = useState<Ball[]>([]);
  const lastSeqRef = useRef(0);

  // AI commentary state
  const [commentaries, setCommentaries] = useState<CommentaryItem[]>([]);
  const lastCommentarySeqRef = useRef(0);
  const previousMatchStatusRef = useRef<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardPlayer[]>([]);
  const [leaderboardError, setLeaderboardError] = useState("");

  const [prediction, setPrediction] = useState("");
  const [predictionMessage, setPredictionMessage] = useState("");
  const [predictionLoading, setPredictionLoading] = useState(false);

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [askLoading, setAskLoading] = useState(false);

  const [chatMessage, setChatMessage] = useState("");
  const [chatItems, setChatItems] = useState<ChatItem[]>([]);
  const [chatError, setChatError] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  const [token, setToken] = useState(
    () => localStorage.getItem("krikbuzz_token") || "",
  );

  const [authMode, setAuthMode] = useState<AuthMode>(null);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("");
  const [notificationLoading, setNotificationLoading] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
  const authHeaders = useCallback(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token],
  );

  const fetchMatch = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/matches`);

      if (!response.ok) {
        throw new Error("Unable to fetch match information.");
      }

      const data = await response.json();
      const demoMatch = data.matches?.find(
        (item: Match) => item.id === MATCH_ID,
      );

      if (!demoMatch) {
        throw new Error("Demo match was not found.");
      }

      const previousStatus = previousMatchStatusRef.current;

      if (
        previousStatus === "COMPLETED" &&
        demoMatch.status === "LIVE"
      ) {
        console.log("Next demo match detected. Clearing previous match data.");

        lastSeqRef.current = 0;
        lastCommentarySeqRef.current = 0;

        setDeliveries([]);
        setCommentaries([]);
        setScorecards([]);
        setLeaderboard([]);
        setLeaderboardError("");

        try {
          localStorage.removeItem("krikbuzz_offline_scorecards");
          localStorage.removeItem("krikbuzz_offline_scorecard");
        } catch (storageError) {
          console.warn("Unable to clear previous offline scorecards:", storageError);
        }
      }

      previousMatchStatusRef.current = demoMatch.status;
      setMatch(demoMatch);
      setApiError("");
    } catch (error) {
      console.error(error);
      setApiError(
        error instanceof Error
          ? error.message
          : "Unable to load live match data.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchScorecard = useCallback(async () => {
    try {
      const responses = await Promise.all([
        fetch(`${API_URL}/matches/${MATCH_ID}/scorecard?innings=1`),
        fetch(`${API_URL}/matches/${MATCH_ID}/scorecard?innings=2`),
      ]);

      if (responses.some((response) => !response.ok)) {
        throw new Error("Unable to fetch both innings scorecards.");
      }

      const data = await Promise.all(
        responses.map((response) => response.json() as Promise<Scorecard>),
      );

      setScorecards(data);

      try {
        localStorage.setItem(
          "krikbuzz_offline_scorecards",
          JSON.stringify(data),
        );
      } catch (storageError) {
        console.warn("Unable to save offline scorecards:", storageError);
      }
    } catch (error) {
      console.error("Scorecard update error:", error);

      try {
        const cached = localStorage.getItem("krikbuzz_offline_scorecards");
        if (cached) {
          setScorecards(JSON.parse(cached) as Scorecard[]);
        } else {
          const oldCache = localStorage.getItem("krikbuzz_offline_scorecard");
          if (oldCache) {
            const oldCard = JSON.parse(oldCache) as Scorecard;
            setScorecards([oldCard]);
          }
        }
      } catch (storageError) {
        console.error("Unable to load offline scorecards:", storageError);
      }
    }
  }, []);

  const fetchDeliveries = useCallback(async () => {
    try {
      const response = await fetch(
        `${API_URL}/matches/${MATCH_ID}/balls?since=${lastSeqRef.current}`,
      );

      if (!response.ok) {
        throw new Error("Unable to fetch ball-by-ball updates.");
      }

      const data = await response.json();
      const newBalls: Ball[] = data.balls || [];

      if (newBalls.length > 0) {
        setDeliveries((previous) => {
          const combined = [...previous, ...newBalls];

          const unique = Array.from(
            new Map(combined.map((ball) => [ball.seq, ball])).values(),
          );

          return unique.sort((a, b) => b.seq - a.seq).slice(0, 12);
        });

        lastSeqRef.current = Math.max(
          lastSeqRef.current,
          ...newBalls.map((ball) => ball.seq),
        );
      }
    } catch (error) {
      console.error("Delivery update error:", error);
    }
  }, []);

  // Fetch AI-generated commentary for new deliveries
  const fetchCommentary = useCallback(async () => {
    try {
      const response = await fetch(
        `${API_URL}/matches/${MATCH_ID}/commentary?since=${lastCommentarySeqRef.current}`,
      );

      if (!response.ok) {
        throw new Error("Unable to fetch AI commentary.");
      }

      const data = await response.json();
      const newCommentaries: CommentaryItem[] = data.commentaries || [];

      if (newCommentaries.length > 0) {
        setCommentaries((previous) => {
          const combined = [...previous, ...newCommentaries];

          // Prevent duplicate commentary for the same ball
          const unique = Array.from(
            new Map(combined.map((item) => [item.ball.seq, item])).values(),
          );

          return unique.sort((a, b) => a.ball.seq - b.ball.seq).slice(-50);
        });

        lastCommentarySeqRef.current = Math.max(
          lastCommentarySeqRef.current,
          ...newCommentaries.map((item) => item.ball.seq),
        );
      }
    } catch (error) {
      console.error("AI commentary update error:", error);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const response = await fetch(
        `${API_URL}/matches/${MATCH_ID}/leaderboard`,
      );

      if (!response.ok) {
        throw new Error("Unable to load leaderboard.");
      }

      const data = await response.json();
      setLeaderboard(data.leaderboard || []);
      setLeaderboardError("");
    } catch (error) {
      console.error(error);
      setLeaderboardError("Leaderboard is currently unavailable.");
    }
  }, []);

  useEffect(() => {
    fetchMatch();
    fetchLeaderboard();
    fetchCommentary();
    fetchScorecard();

    const matchInterval = setInterval(fetchMatch, 3000);
    const deliveryInterval = setInterval(fetchDeliveries, 3000);
    const commentaryInterval = setInterval(fetchCommentary, 3000);
    const leaderboardInterval = setInterval(fetchLeaderboard, 10000);
    const scorecardInterval = setInterval(fetchScorecard, 3000);

    return () => {
      clearInterval(matchInterval);
      clearInterval(deliveryInterval);
      clearInterval(commentaryInterval);
      clearInterval(leaderboardInterval);
      clearInterval(scorecardInterval);
    };
  }, [fetchMatch, fetchDeliveries, fetchLeaderboard, fetchCommentary, fetchScorecard]);

  useEffect(() => {
    if (!match) return;

    if (lastSeqRef.current === 0 && match.lastSeq > 0) {
      lastSeqRef.current = Math.max(0, match.lastSeq - 12);
    }

    fetchDeliveries();
  }, [match?.id, fetchDeliveries]);

  const handleAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!authMode) return;

    setAuthLoading(true);
    setAuthMessage("");

    try {
      const endpoint = authMode === "signup" ? "/auth/signup" : "/auth/login";

      const body =
        authMode === "signup"
          ? {
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
            }
          : {
              email: authEmail.trim(),
              password: authPassword,
            };

      const response = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(getErrorMessage(data, "Authentication failed."));
      }

      if (!data.token) {
        throw new Error("The server did not return an authentication token.");
      }

      localStorage.setItem("krikbuzz_token", data.token);
      setToken(data.token);
      setCurrentUser(data.user?.name || data.user?.email || authEmail);
      setAuthMessage("Successfully authenticated!");
      setAuthMode(null);
      setAuthPassword("");
      setAuthName("");
      setAuthEmail("");
    } catch (error) {
      setAuthMessage(
        error instanceof Error ? error.message : "Authentication failed.",
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnableNotifications = async () => {
    if (!token || notificationLoading) return;

    setNotificationLoading(true);
    setNotificationStatus("");

    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("Push notifications are not supported by this browser.");
      }

      if (!("Notification" in window)) {
        throw new Error("Browser notifications are not supported.");
      }

      const permission = await Notification.requestPermission();

      if (permission !== "granted") {
        throw new Error("Please allow notifications in your browser settings.");
      }

      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      const keyResponse = await fetch(
        `${API_URL}/notifications/vapid-public-key`,
      );
      const keyData = await keyResponse.json();

      if (!keyResponse.ok || !keyData.publicKey) {
        throw new Error(keyData.message || "Unable to load notification key.");
      }

      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }

      const response = await fetch(`${API_URL}/notifications/subscribe`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(subscription),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to enable notifications.");
      }

      setNotificationStatus("Wicket notifications enabled!");
    } catch (error) {
      setNotificationStatus(
        error instanceof Error ? error.message : "Unable to enable notifications.",
      );
    } finally {
      setNotificationLoading(false);
    }
  };
  const handleLogout = () => {
    localStorage.removeItem("krikbuzz_token");
    setToken("");
    setCurrentUser("");
    setAuthMessage("You have been logged out.");
    setChatItems([]);
  };

  const handlePrediction = async () => {
    if (!prediction || !match) return;

    if (!token) {
      setPredictionMessage("Please log in before submitting a prediction.");
      setAuthMode("login");
      return;
    }

    const currentOver = match.currentOverNumber ?? 0;
    const currentBall = match.currentBallInOver ?? 0;
    const targetOver = currentBall > 0 ? currentOver + 1 : currentOver;

    const bucketMap: Record<string, string> = {
      "0–5": "ZERO_TO_FIVE",
      "6–10": "SIX_TO_TEN",
      "11+": "ELEVEN_PLUS",
    };

    setPredictionLoading(true);
    setPredictionMessage("");

    try {
      const response = await fetch(
        `${API_URL}/matches/${MATCH_ID}/predictions`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            innings: match.currentInnings,
            over: targetOver,
            bucket: bucketMap[prediction],
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(getErrorMessage(data, "Unable to submit prediction."));
      }

      setPredictionMessage(`Prediction submitted for over ${targetOver}!`);
      setPrediction("");
      fetchLeaderboard();
    } catch (error) {
      setPredictionMessage(
        error instanceof Error ? error.message : "Unable to submit prediction.",
      );
    } finally {
      setPredictionLoading(false);
    }
  };

  const handleAsk = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!question.trim()) return;

    if (!token) {
      setAnswer("Please log in to use the AI match assistant.");
      setAuthMode("login");
      return;
    }

    setAskLoading(true);
    setAnswer("");

    try {
      const response = await fetch(`${API_URL}/matches/${MATCH_ID}/ask`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ question: question.trim() }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(getErrorMessage(data, "Unable to answer question."));
      }

      setAnswer(data.answer || "No answer was returned.");
    } catch (error) {
      setAnswer(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setAskLoading(false);
    }
  };

  const handleChat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!chatMessage.trim()) return;

    if (!token) {
      setChatError("Please log in to send a message.");
      setAuthMode("login");
      return;
    }

    setChatLoading(true);
    setChatError("");

    try {
      const response = await fetch(`${API_URL}/matches/${MATCH_ID}/chat`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ text: chatMessage.trim() }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(getErrorMessage(data, "Unable to send message."));
      }

      const savedMessage = data.message || data;

      setChatItems((previous) => [
        ...previous,
        {
          id: savedMessage.id || `${Date.now()}`,
          text: savedMessage.text || chatMessage.trim(),
          name:
            savedMessage.user?.name ||
            savedMessage.name ||
            currentUser ||
            "You",
        },
      ]);

      setChatMessage("");
    } catch (error) {
      setChatError(
        error instanceof Error ? error.message : "Unable to send message.",
      );
    } finally {
      setChatLoading(false);
    }
  };

  const formatInnings = (innings: number) => {
    if (innings === 1) return "1st Innings";
    if (innings === 2) return "2nd Innings";
    if (innings === 3) return "3rd Innings";
    return `${innings}th Innings`;
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#">
          <span className="brand-icon">K</span>
          <span>
            KRIK<span className="brand-accent">BUZZ</span>
          </span>
          <span className="brand-live">LIVE</span>
        </a>

        <nav className="main-nav" aria-label="Main navigation">
          {["Live", "Matches", "Leaderboard"].map((tab) => (
            <button
              key={tab}
              className={activeTab === tab ? "nav-link active" : "nav-link"}
              onClick={() => {
                setActiveTab(tab);

                if (tab === "Live") {
                  fetchMatch();
                  document.getElementById("live-section")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }

                if (tab === "Matches") {
                  document.getElementById("matches-section")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }

                if (tab === "Leaderboard") {
                  fetchLeaderboard();
                  document
                    .getElementById("leaderboard-section")
                    ?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                }
              }}
            >
              {tab}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="online-indicator">
            <i /> Live updates
          </span>

          {token ? (
            <>
              <span className="player-name">{currentUser || "Logged in"}</span>
              <button
                className="login-button"
                onClick={handleEnableNotifications}
                disabled={notificationLoading}
              >
                {notificationLoading ? "Please wait..." : "Enable Wicket Alerts"}
              </button>
              <button className="login-button" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <button
                className="login-button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthMessage("");
                }}
              >
                Log in
              </button>
              <button
                className="signup-button"
                onClick={() => {
                  setAuthMode("signup");
                  setAuthMessage("");
                }}
              >
                Sign up
              </button>
            </>
          )}
        </div>
      </header>

      {notificationStatus && (
        <p
          className="page-subtitle"
          role="status"
          style={{ textAlign: "center", margin: "10px 0" }}
        >
          {notificationStatus}
        </p>
      )}

      <main className="dashboard">
        {!isOnline && (
          <p
            role="status"
            className="page-subtitle"
            style={{
              textAlign: "center",
              color: "#f59e0b",
              fontWeight: 600,
            }}
          >
            Offline mode — showing the last saved scorecard when available.
          </p>
        )}
        {loading && (
          <p className="page-subtitle" role="status">
            Loading live match data...
          </p>
        )}

        {apiError && (
          <p role="alert" style={{ color: "#ff6b6b" }}>
            {apiError}
          </p>
        )}

        {authMode && (
          <section className="panel" style={{ marginBottom: 24 }}>
            <div className="panel-heading">
              <h2>
                {authMode === "login" ? "Welcome back" : "Create account"}
              </h2>
              <button className="text-button" onClick={() => setAuthMode(null)}>
                Close
              </button>
            </div>

            <form onSubmit={handleAuth}>
              {authMode === "signup" && (
                <input
                  value={authName}
                  onChange={(event) => setAuthName(event.target.value)}
                  placeholder="Your name"
                  aria-label="Your name"
                  required
                />
              )}

              <input
                type="email"
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                placeholder="Email address"
                aria-label="Email address"
                required
              />

              <input
                type="password"
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                placeholder="Password"
                aria-label="Password"
                required
              />

              <button
                className="primary-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "login"
                    ? "Log in"
                    : "Create account"}
              </button>
            </form>

            {authMessage && <p role="status">{authMessage}</p>}

            <button
              className="text-button"
              onClick={() =>
                setAuthMode(authMode === "login" ? "signup" : "login")
              }
            >
              {authMode === "login"
                ? "Need an account? Sign up"
                : "Already registered? Log in"}
            </button>
          </section>
        )}

        {!authMode && authMessage && (
          <p role="status" className="page-subtitle">
            {authMessage}
          </p>
        )}

        <section id="live-section" className="page-heading">
          <div>
            <p className="eyebrow">CRICKET • CONNECT • COMPETE</p>
            <h1>Match Centre</h1>
            <p className="page-subtitle">Every ball. Every moment. Live.</p>
          </div>
          <div className="match-status">
            <i /> {match?.status === "COMPLETED" ? "MATCH COMPLETED" : "MATCH IN PROGRESS"}
          </div>
        </section>

        <section id="matches-section" className="match-card">
          <div className="match-card-top">
            <span>INTERNATIONAL FRIENDLY SERIES</span>
            <span className={match?.status === "COMPLETED" ? "live-pill completed" : "live-pill"}>
              <i /> {match?.status === "COMPLETED" ? "COMPLETED" : "LIVE"}
            </span>
          </div>

          <div className={`teams-score ${
            match?.status === "COMPLETED" &&
            scorecards.some((card) => card.innings === 1) &&
            scorecards.some((card) => card.innings === 2)
              ? "teams-score-completed"
              : ""
          }`}>
            <div className="team-block">
              <div className="team-flag india-flag">🇮🇳</div>
              <div>
                <h2>{match?.homeTeam || "India"}</h2>
                <p className="team-code">IND</p>
                {match?.status === "COMPLETED" && scorecards.some((card) => card.innings === 1) && scorecards.some((card) => card.innings === 2) && (
                    <div className="completed-team-score">
                      <strong>
                        {scorecards.find((card) => card.innings === 1)!.total.runs}/
                        {scorecards.find((card) => card.innings === 1)!.total.wickets}
                      </strong>
                      <span>
                        {scorecards.find((card) => card.innings === 1)!.total.overs} OVERS
                      </span>
                    </div>
                  )}
              </div>
            </div>

            {!(match?.status === "COMPLETED" &&
              scorecards.some((card) => card.innings === 1) &&
              scorecards.some((card) => card.innings === 2)) && (
              <div className="score-block">
                <div className="main-score">
                  {match ? (
                    <>
                      {match.score.runs}
                      <span>/{match.score.wickets}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </div>
                <div className="score-meta">
                  {match ? `${match.score.overs} OVERS` : "Loading..."}
                </div>
                <div className="score-runrate">
                  Run rate{" "}
                  <strong>{match ? match.score.runRate.toFixed(2) : "—"}</strong>
                </div>
              </div>
            )}

            <div className="team-block team-away">
              <div>
                <h2>{match?.awayTeam || "Australia"}</h2>
                <p className="team-code">AUS</p>
                {match?.status === "COMPLETED" && scorecards.some((card) => card.innings === 1) && scorecards.some((card) => card.innings === 2) && (
                    <div className="completed-team-score">
                      <strong>
                        {scorecards.find((card) => card.innings === 2)!.total.runs}/
                        {scorecards.find((card) => card.innings === 2)!.total.wickets}
                      </strong>
                      <span>
                        {scorecards.find((card) => card.innings === 2)!.total.overs} OVERS
                      </span>
                    </div>
                  )}
              </div>
              <div className="team-flag">🇦🇺</div>
            </div>
          </div>

          <div className="match-divider" />

          <div className="match-summary">
            <span>
              {match?.status === "COMPLETED"
                ? match.result?.text || "Match completed"
                : match
                  ? `${match.currentInnings === 2 ? match.awayTeam : match.homeTeam} batting`
                  : "Loading match..."}
            </span>
            <span className="summary-separator">•</span>
            <span>{match?.status === "COMPLETED" ? "Full-time result" : "Live match updates"}</span>
          </div>

          <div className="match-stats">
            <div>
              <span>Current innings</span>
              <strong>
                {match ? formatInnings(match.currentInnings) : "—"}
              </strong>
            </div>
            <div>
              <span>Wickets</span>
              <strong>{match ? `${match.score.wickets} / 10` : "—"}</strong>
            </div>
            <div>
              <span>Overs</span>
              <strong>
                {match ? `${match.score.overs} OVERS` : "Loading..."}
              </strong>
            </div>
            <div>
              <span>Run rate</span>
              <strong>{match ? match.score.runRate.toFixed(2) : "—"}</strong>
            </div>
          </div>
        </section>

        <div className="content-grid">
          <div className="main-column">
            <section className="panel scorecard-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">THE ACTION</p>
                  <h2>Match scorecard</h2>
                </div>
                <span className="live-text">
                  <i /> {match?.status === "COMPLETED" ? "COMPLETED" : "LIVE"}
                </span>
              </div>

              {scorecards.map((card) => (
                <div key={card.innings}>
                  <div className="innings-strip">
                    <span>{formatInnings(card.innings).toUpperCase()} SCORECARD</span>
                    <strong>
                      {card.total.runs}/{card.total.wickets}
                      <small> ({card.total.overs} overs)</small>
                    </strong>
                  </div>

                  <h3 className="scorecard-section-title">Batting</h3>
                  {card.batting.length > 0 ? (
                    <>
                      <div className="batter-row table-heading">
                        <strong>Batter</strong>
                        <span>R</span>
                        <span>B</span>
                        <span>4s</span>
                        <span>6s</span>
                        <span>SR</span>
                      </div>
                      {card.batting.map((batter, index) => (
                        <div className="batter-row" key={`${batter.batter}-${index}`}>
                          <strong>
                            {batter.batter}
                            {!batter.isOut && <span className="not-out-star">*</span>}
                          </strong>
                          <span>{batter.runs}</span>
                          <span>{batter.balls}</span>
                          <span>{batter.fours}</span>
                          <span>{batter.sixes}</span>
                          <span>{batter.strikeRate.toFixed(2)}</span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="panel-description">Waiting for batting data...</p>
                  )}

                  <h3 className="scorecard-section-title">Bowling</h3>
                  {card.bowling.length > 0 ? (
                    <>
                      <div className="batter-row table-heading">
                        <strong>Bowler</strong>
                        <span>O</span>
                        <span>M</span>
                        <span>R</span>
                        <span>W</span>
                        <span>Econ</span>
                      </div>
                      {card.bowling.map((bowler, index) => (
                        <div className="batter-row" key={`${bowler.bowler}-${index}`}>
                          <strong>{bowler.bowler}</strong>
                          <span>{bowler.overs}</span>
                          <span>{bowler.maidens}</span>
                          <span>{bowler.runs}</span>
                          <span>{bowler.wickets}</span>
                          <span>{bowler.economy.toFixed(2)}</span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="panel-description">Waiting for bowling data...</p>
                  )}

                  <div className="innings-strip bowling-strip">
                    <span>INNINGS RUN RATE</span>
                    <strong>{card.total.runRate.toFixed(2)}</strong>
                  </div>
                  <div className="batter-row">
                    <strong>Legal deliveries</strong>
                    <span>{card.total.legalBalls}</span>
                  </div>
                </div>
              ))}
              <div className="batter-row">
                <strong>Legal deliveries</strong>
                <span>{scorecards.reduce((total, card) => total + card.total.legalBalls, 0)}</span>
              </div>

              <div className="batter-row">
                <strong>Match status</strong>
                <span>{match?.status || "Loading"}</span>
              </div>

              <div className="batter-row">
                <strong>Last ball sequence</strong>
                <span>{match?.lastSeq ?? "—"}</span>
              </div>
            </section>

            <section className="panel commentary-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">BALL BY BALL</p>
                  <h2>Live commentary</h2>
                </div>
                <span className="commentary-count">
                  {deliveries.length} recent deliveries
                </span>
              </div>

              {deliveries.length > 0 ? (
                <>
                  <div className="over-label">
                    OVER {Math.max(0, (deliveries[0].overNumber ?? 1) - 1)}
                  </div>

                  <div className="delivery-list">
                    {deliveries.map((ball) => {
                      const description = getBallDescription(ball);

                      const aiCommentary = commentaries.find(
                        (item) => item.ball.seq === ball.seq,
                      );

                      return (
                        <article className="delivery-item" key={ball.seq}>
                          <span className="delivery-over">
                            {getBallOver(ball)}
                          </span>
                          <span className={`delivery-runs ${description.type}`}>
                            {description.text}
                          </span>
                          <p>{description.detail}</p>

                          {aiCommentary && (
                            <p className="ai-commentary">
                              {aiCommentary.source === "GEMINI" ? "✨ GEMINI AI" : "⚡ LOCAL COMMENTARY"}: {aiCommentary.text}
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="panel-description">
                  {loading
                    ? "Loading deliveries..."
                    : "Waiting for the next delivery..."}
                </p>
              )}
            </section>
          </div>

          <aside className="side-column">
            <section className="panel prediction-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">MAKE YOUR CALL</p>
                  <h2>Over prediction</h2>
                </div>
                <span className="prediction-icon">✦</span>
              </div>

              <p className="panel-description">
                Predict how many runs India will score in the next over.
              </p>

              <div className="prediction-options">
                {["0–5", "6–10", "11+"].map((option) => (
                  <button
                    key={option}
                    className={
                      prediction === option
                        ? "prediction-option selected"
                        : "prediction-option"
                    }
                    onClick={() => {
                      setPrediction(option);
                      setPredictionMessage("");
                    }}
                  >
                    {option}
                    <small>RUNS</small>
                  </button>
                ))}
              </div>

              <button
                className="primary-button"
                disabled={!prediction || predictionLoading || !match}
                onClick={handlePrediction}
              >
                {predictionLoading ? "Submitting..." : "Submit prediction"}
              </button>

              {predictionMessage && (
                <p className="prediction-note" role="status">
                  {predictionMessage}
                </p>
              )}

              <p className="prediction-note">
                One prediction per fan for each over.
              </p>
            </section>

            <section
              id="leaderboard-section"
              className="panel leaderboard-panel"
            >
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">FAN COMPETITION</p>
                  <h2>Leaderboard</h2>
                </div>
                <span className="trophy-icon">🏆</span>
              </div>

              {leaderboardError && (
                <p className="panel-description">{leaderboardError}</p>
              )}

              {leaderboard.length > 0 ? (
                leaderboard.slice(0, 5).map((player) => (
                  <div className="leaderboard-row" key={player.userId}>
                    <span className={`rank rank-${player.rank}`}>
                      {player.rank}
                    </span>
                    <span className="player-name">{player.name}</span>
                    <strong>
                      {player.points} <small>pts</small>
                    </strong>
                  </div>
                ))
              ) : (
                <p className="panel-description">
                  No settled predictions yet. Be the first to compete!
                </p>
              )}

              <button className="text-button" onClick={fetchLeaderboard}>
                Refresh leaderboard →
              </button>
            </section>

            <section className="panel ask-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">AI MATCH ASSISTANT</p>
                  <h2>Ask Krikbuzz</h2>
                </div>
                <span className="ai-icon">✧</span>
              </div>

              <p className="panel-description">
                Ask questions about the current match.
              </p>

              <form onSubmit={handleAsk}>
                <input
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Ask about the match..."
                  aria-label="Ask a question about the match"
                />
                <button
                  type="submit"
                  aria-label="Send question"
                  disabled={askLoading || !question.trim()}
                >
                  {askLoading ? "..." : "↑"}
                </button>
              </form>

              {answer && (
                <div className="ask-answer" role="status" aria-live="polite">
                  <strong>✧ Krikbuzz Answer</strong>
                  <p>{answer}</p>
                </div>
              )}
            </section>

            <section className="panel chat-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">FAN ZONE</p>
                  <h2>Live chat</h2>
                </div>
                <span className="online-count">
                  <i /> Fan zone
                </span>
              </div>

              <div className="chat-messages" aria-live="polite">
                {chatItems.length > 0 ? (
                  chatItems.map((item, index) => (
                    <p key={item.id || index}>
                      <strong className="chat-user user-one">
                        {item.name || item.user?.name || "Fan"}
                      </strong>{" "}
                      {item.text}
                    </p>
                  ))
                ) : (
                  <p className="panel-description">
                    Join the conversation and share your thoughts!
                  </p>
                )}
              </div>

              {chatError && (
                <p className="panel-description" role="alert">
                  {chatError}
                </p>
              )}

              <form className="chat-form" onSubmit={handleChat}>
                <input
                  value={chatMessage}
                  onChange={(event) => setChatMessage(event.target.value)}
                  placeholder="Say something..."
                  aria-label="Write a chat message"
                  maxLength={500}
                />
                <button
                  type="submit"
                  aria-label="Send chat message"
                  disabled={chatLoading || !chatMessage.trim()}
                >
                  {chatLoading ? "..." : "↑"}
                </button>
              </form>
            </section>
          </aside>
        </div>

        <footer className="footer">
          <a className="brand footer-brand" href="#">
            <span className="brand-icon">K</span>
            <span>
              KRIK<span className="brand-accent">BUZZ</span>
            </span>
          </a>
          <span>Built for cricket fans, by cricket fans.</span>
          <span>© 2026 Krikbuzz Live</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
