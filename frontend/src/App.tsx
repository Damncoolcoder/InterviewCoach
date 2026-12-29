import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Calendar,
  GraduationCap,
  History,
  Mic,
  Moon,
  ShieldAlert,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import { api } from "./api/client";
import { HistoryView } from "./components/HistoryView";
import { InterviewRoom } from "./components/InterviewRoom";
import { QuestionBankEditor } from "./components/QuestionBankEditor";
import { RapidFireDrill } from "./components/RapidFireDrill";
import { RedFlagAudit } from "./components/RedFlagAudit";
import { ReportView } from "./components/ReportView";
import { SetupPanel } from "./components/SetupPanel";
import { type CoachPrefill, VisaCoachLab } from "./components/VisaCoachLab";
import type {
  BodyLanguageSummary,
  CandidateProfile,
  HealthResponse,
  InteractionMode,
  ProgressResponse,
  QuestionBank,
  SessionResponse,
  StrictnessLevel,
} from "./types";

type Tab = "practice" | "coach" | "audit" | "drill" | "banks" | "history";

export default function App() {
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("tab");
      if (q && ["practice", "coach", "audit", "drill", "banks", "history"].includes(q)) {
        return q as Tab;
      }
    } catch {
      // Ignore
    }
    return "practice";
  });
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const qTheme = new URLSearchParams(window.location.search).get("theme");
      if (qTheme === "dark" || qTheme === "light") return qTheme;
      return localStorage.getItem("interview_coach_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [targetDate, setTargetDate] = useState<string>(() => {
    try {
      return localStorage.getItem("interview_coach_target_date") || "";
    } catch {
      return "";
    }
  });
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [modes, setModes] = useState<QuestionBank[]>([]);
  const [profiles, setProfiles] = useState<CandidateProfile[]>([]);
  const [coachPrefill, setCoachPrefill] = useState<CoachPrefill | null>(null);
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("interview_coach_theme", theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const refreshProfiles = useCallback(async () => {
    try {
      const list = await api.listProfiles();
      setProfiles(list);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [h, m, p] = await Promise.all([
          api.health(),
          api.listModes(),
          api.listProfiles().catch(() => [] as CandidateProfile[]),
        ]);
        setHealth(h);
        setModes(m);
        setProfiles(p);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Cannot reach InterviewCoach backend: ${err.message}`
            : "Cannot reach backend."
        );
      } finally {
        setLoadingInit(false);
      }
    })();
  }, []);

  const refreshHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const p = await api.getProgress();
      setProgress(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history.");
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "history") {
      refreshHistory();
    }
  }, [tab, refreshHistory]);

  const handleSaveProfile = async (payload: {
    name: string;
    mode: string;
    notes: string;
    documentName: string | null;
  }) => {
    await api.saveProfile({
      name: payload.name,
      mode: payload.mode,
      notes: payload.notes,
      document_name: payload.documentName,
    });
    await refreshProfiles();
  };

  const handleDeleteProfile = async (profileId: string) => {
    await api.deleteProfile(profileId);
    await refreshProfiles();
  };

  const handleJumpToCoach = (params: CoachPrefill) => {
    setCoachPrefill(params);
    setTab("coach");
  };

  const handleTargetDateChange = (val: string) => {
    setTargetDate(val);
    try {
      localStorage.setItem("interview_coach_target_date", val);
    } catch {
      // Ignore storage errors
    }
  };

  const daysLeft = (() => {
    if (!targetDate) return null;
    const t = new Date(targetDate + "T00:00:00");
    if (Number.isNaN(t.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil((t.getTime() - today.getTime()) / 86400000);
  })();

  const handleStartSession = async (params: {
    mode: string;
    candidateNotes: string;
    documentName: string | null;
    interactionMode: InteractionMode;
    strictness: StrictnessLevel;
    maxQuestions: number;
  }) => {
    setStarting(true);
    setError(null);
    try {
      const created = await api.createSession({
        mode: params.mode,
        candidate_notes: params.candidateNotes,
        document_name: params.documentName,
        interaction_mode: params.interactionMode,
        strictness: params.strictness,
        max_questions: params.maxQuestions,
      });
      setSession(created);
      setTab("practice");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start interview.");
    } finally {
      setStarting(false);
    }
  };

  const handleSubmitAnswer = async (payload: {
    answer: string;
    answerDurationSec?: number;
    longPauseCount?: number;
    interrupted?: boolean;
    finishAfter?: boolean;
    bodyLanguage?: BodyLanguageSummary | null;
  }) => {
    if (!session) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitAnswer(session.id, {
        answer: payload.answer,
        answer_duration_sec: payload.answerDurationSec,
        long_pause_count: payload.longPauseCount ?? 0,
        interrupted: payload.interrupted ?? false,
        finish_after: payload.finishAfter ?? false,
        body_language: payload.bodyLanguage ?? null,
      });

      const updatedTurns = session.turns.map((t) =>
        t.turn_index === res.answered_turn.turn_index ? res.answered_turn : t
      );
      if (res.next_turn) {
        updatedTurns.push(res.next_turn);
      }
      const nextSession: SessionResponse = {
        ...session,
        turns: updatedTurns,
        api_calls_used: res.api_calls_used,
        retry_notice: res.retry_notice,
      };
      setSession(nextSession);

      if (res.is_complete) {
        await handleFinishSession(nextSession.id, payload.bodyLanguage ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit answer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishSession = async (
    sessionIdOverride?: string,
    bodyLanguage?: BodyLanguageSummary | null
  ) => {
    const targetId = sessionIdOverride || session?.id;
    if (!targetId) return;
    setFinishing(true);
    setError(null);
    try {
      const completed = await api.finishSession(targetId, bodyLanguage ?? null);
      setSession(completed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate final report.");
    } finally {
      setFinishing(false);
    }
  };

  const handleOpenSession = async (sessionId: string) => {
    setError(null);
    try {
      const loaded = await api.getSession(sessionId);
      setSession(loaded);
      setTab("practice");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open session.");
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await api.deleteSession(sessionId);
      if (session?.id === sessionId) setSession(null);
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete session.");
    }
  };

  const activeBank = modes.find((m) => m.id === session?.mode);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <GraduationCap size={19} />
            </div>
            <div>
              <div className="row-gap" style={{ gap: 8 }}>
                <span className="brand-title">InterviewCoach</span>
                <span className="practice-pill">Practice-Only</span>
                {daysLeft !== null && daysLeft >= 0 && (
                  <span className="badge badge-warn">
                    <Calendar size={11} /> {daysLeft}d left
                  </span>
                )}
              </div>
            </div>
          </div>

          <nav className="nav-tabs" style={{ flexWrap: "wrap" }}>
            <button
              type="button"
              className={`nav-tab ${tab === "practice" ? "active" : ""}`}
              onClick={() => setTab("practice")}
            >
              <Mic size={15} /> Mock Interview
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === "coach" ? "active" : ""}`}
              onClick={() => setTab("coach")}
            >
              <Sparkles size={15} /> Visa Coach
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === "audit" ? "active" : ""}`}
              onClick={() => setTab("audit")}
            >
              <ShieldAlert size={15} /> Red-Flag Audit
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === "drill" ? "active" : ""}`}
              onClick={() => setTab("drill")}
            >
              <Zap size={15} /> 60s Drill
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === "banks" ? "active" : ""}`}
              onClick={() => setTab("banks")}
            >
              <BookOpen size={15} /> Question Banks
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === "history" ? "active" : ""}`}
              onClick={() => setTab("history")}
            >
              <History size={15} /> History
            </button>
            <button
              type="button"
              className="nav-tab"
              title="Toggle light/dark theme"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            >
              {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </nav>
        </div>
      </header>

      <main className="main-content">
        {loadingInit ? (
          <div className="card muted">Connecting to InterviewCoach backend...</div>
        ) : (
          <>
            {error && !session && <div className="alert alert-danger">{error}</div>}

            {tab === "practice" && (
              <>
                {!session && (
                  <SetupPanel
                    modes={modes}
                    profiles={profiles}
                    geminiConfigured={Boolean(health?.gemini_configured)}
                    voiceEnabled={true}
                    webcamEnabled={true}
                    onSaveProfile={handleSaveProfile}
                    onDeleteProfile={handleDeleteProfile}
                    onStartSession={handleStartSession}
                    starting={starting}
                  />
                )}

                {session && session.status === "in_progress" && (
                  <InterviewRoom
                    session={session}
                    modeBank={activeBank}
                    submitting={submitting}
                    finishing={finishing}
                    error={error}
                    onSubmitAnswer={handleSubmitAnswer}
                    onFinishSession={(bodyLang) => handleFinishSession(undefined, bodyLang)}
                  />
                )}

                {session && session.status === "completed" && (
                  <ReportView
                    session={session}
                    onStartNew={() => {
                      setSession(null);
                      setError(null);
                    }}
                    onBackToHistory={() => setTab("history")}
                    onCoachAnswer={(params) => handleJumpToCoach(params)}
                  />
                )}
              </>
            )}

            {tab === "coach" && modes.length > 0 && (
              <VisaCoachLab
                modes={modes}
                profiles={profiles}
                geminiConfigured={Boolean(health?.gemini_configured)}
                prefill={coachPrefill}
                onPrefillConsumed={() => setCoachPrefill(null)}
              />
            )}

            {tab === "audit" && modes.length > 0 && (
              <RedFlagAudit
                modes={modes}
                profiles={profiles}
                geminiConfigured={Boolean(health?.gemini_configured)}
                onCoachQuestion={(params) => handleJumpToCoach(params)}
              />
            )}

            {tab === "drill" && modes.length > 0 && (
              <RapidFireDrill
                modes={modes}
                onCoachQuestion={(params) => handleJumpToCoach(params)}
              />
            )}

            {tab === "banks" && modes.length > 0 && (
              <QuestionBankEditor
                modes={modes}
                onUpdated={(updated) =>
                  setModes((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
                }
              />
            )}

            {tab === "history" && (
              <HistoryView
                progress={progress}
                loading={loadingHistory}
                targetDate={targetDate}
                onTargetDateChange={handleTargetDateChange}
                onOpenSession={handleOpenSession}
                onDeleteSession={handleDeleteSession}
                onDataRestored={async () => {
                  await Promise.all([refreshHistory(), refreshProfiles()]);
                }}
              />
            )}
          </>
        )}
      </main>

      <footer className="footer-note">
        InterviewCoach — Free, local-first, practice-only mock interviewer · Gemini Flash-Lite (
        {health?.gemini_model || "gemini-3.5-flash-lite"}) · No screen hiding or live help during
        real interviews.
      </footer>
    </div>
  );
}
