import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Clock,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  Zap,
} from "lucide-react";
import { useMicLevel } from "../hooks/useMicLevel";
import { useVoiceInterview } from "../hooks/useVoiceInterview";
import type { QuestionBank } from "../types";

interface RapidFireDrillProps {
  modes: QuestionBank[];
  onCoachQuestion: (params: { mode: string; question: string; roughAnswer: string }) => void;
}

interface DrillResult {
  question: string;
  answer: string;
  durationSec: number;
  wordCount: number;
  wpm: number | null;
  fillerCount: number;
  longPauses: number;
  timedOut: boolean;
}

const FILLER_REGEX =
  /\b(?:um+|uh+|erm+|like|you\s+know|i\s+mean|basically|actually|literally|sort\s+of|kind\s+of|okay\s+so)\b/gi;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function RapidFireDrill({ modes, onCoachQuestion }: RapidFireDrillProps) {
  const [modeId, setModeId] = useState<string>(modes[0]?.id || "f1_visa");
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [secondsPerQ, setSecondsPerQ] = useState<number>(15);
  const [stage, setStage] = useState<"setup" | "running" | "summary">("setup");
  const [questions, setQuestions] = useState<string[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [draft, setDraft] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(15);
  const [results, setResults] = useState<DrillResult[]>([]);

  const selectedBank = modes.find((m) => m.id === modeId) || modes[0];
  const allBankQuestions = useMemo(
    () => (selectedBank ? selectedBank.categories.flatMap((c) => c.questions) : []),
    [selectedBank]
  );

  const voice = useVoiceInterview({
    enabled: stage === "running",
    strictBrisk: false,
    maxAnswerSeconds: secondsPerQ,
    maxAnswerWords: 999,
    interruptMessage: "",
    onTranscriptUpdate: (txt) => setDraft(txt),
  });

  const micLevel = useMicLevel(voice.isListening);

  const commitCurrentAndAdvance = (timedOut: boolean) => {
    voice.stopListening();
    voice.stopSpeaking();

    const q = questions[currentIdx] || "";
    const clean = draft.trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    const elapsed = Math.max(1, secondsPerQ - secondsLeft);
    const wpm = words > 0 ? Math.round((words / elapsed) * 60) : null;
    const fillers = clean ? (clean.match(FILLER_REGEX) || []).length : 0;

    const entry: DrillResult = {
      question: q,
      answer: clean || "(No spoken or typed answer)",
      durationSec: elapsed,
      wordCount: words,
      wpm,
      fillerCount: fillers,
      longPauses: voice.longPauseCount,
      timedOut,
    };

    const nextResults = [...results, entry];
    setResults(nextResults);

    if (currentIdx + 1 >= questions.length) {
      setStage("summary");
    } else {
      setCurrentIdx((i) => i + 1);
      setDraft("");
      setSecondsLeft(secondsPerQ);
      voice.resetTurnVoiceMetrics();
    }
  };

  // Speak question and auto-start mic when entering a new drill question
  useEffect(() => {
    if (stage !== "running" || !questions[currentIdx]) return;
    setSecondsLeft(secondsPerQ);
    voice.resetTurnVoiceMetrics();
    voice.speakText(questions[currentIdx], () => {
      if (voice.sttSupported) {
        voice.startListening("");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, currentIdx]);

  // Strict per-question countdown timer
  useEffect(() => {
    if (stage !== "running") return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          commitCurrentAndAdvance(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, currentIdx, draft, results]);

  const startDrill = () => {
    const picked = shuffle(allBankQuestions).slice(0, Math.min(questionCount, allBankQuestions.length));
    if (picked.length === 0) return;
    setQuestions(picked);
    setResults([]);
    setCurrentIdx(0);
    setDraft("");
    setSecondsLeft(secondsPerQ);
    setStage("running");
  };

  const totalWords = results.reduce((a, r) => a + r.wordCount, 0);
  const totalFillers = results.reduce((a, r) => a + r.fillerCount, 0);
  const totalPauses = results.reduce((a, r) => a + r.longPauses, 0);
  const avgWords = results.length ? (totalWords / results.length).toFixed(1) : "0";

  return (
    <div className="stack">
      <div className="card">
        <div className="row-between">
          <div>
            <div className="row-gap" style={{ marginBottom: 4 }}>
              <Zap size={18} color="#2563eb" />
              <h2 className="section-title" style={{ margin: 0 }}>
                60-Second Rapid-Fire Counter Drill
              </h2>
              <span className="badge badge-success">0 Gemini API calls · Unlimited Free Practice</span>
            </div>
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Train your reflex to answer in 1–2 calm sentences before the timer hits zero — pulls
              straight from your editable JSON question banks using only browser Web Speech API.
            </p>
          </div>
          {stage !== "setup" && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                voice.stopListening();
                voice.stopSpeaking();
                setStage("setup");
              }}
            >
              <RotateCcw size={14} /> Reset Drill
            </button>
          )}
        </div>
      </div>

      {stage === "setup" && (
        <div className="card stack">
          <div className="grid-3">
            <div>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}>
                Question Bank Mode
              </label>
              <select
                className="select"
                value={modeId}
                onChange={(e) => {
                  const id = e.target.value;
                  setModeId(id);
                  setSecondsPerQ(id === "f1_visa" ? 15 : 30);
                }}
              >
                {modes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.categories.reduce((a, c) => a + c.questions.length, 0)} Qs)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}>
                Questions in Sprint
              </label>
              <select
                className="select"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
              >
                {[4, 5, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} Questions
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}>
                Strict Time Limit per Answer
              </label>
              <select
                className="select"
                value={secondsPerQ}
                onChange={(e) => setSecondsPerQ(Number(e.target.value))}
              >
                <option value={12}>12 sec (Ultra-fast F-1)</option>
                <option value={15}>15 sec (Real F-1 Counter)</option>
                <option value={20}>20 sec (Brisk)</option>
                <option value={30}>30 sec (Standard)</option>
                <option value={45}>45 sec (Technical / HR)</option>
              </select>
            </div>
          </div>

          <button type="button" className="btn btn-primary" onClick={startDrill}>
            <Play size={16} /> Start Rapid-Fire Sprint ({questionCount} Qs × {secondsPerQ}s)
          </button>
        </div>
      )}

      {stage === "running" && (
        <div className="card stack">
          <div className="row-between">
            <span className="badge badge-accent">
              Question {currentIdx + 1} of {questions.length}
            </span>
            <span
              className={`badge ${secondsLeft <= 5 ? "badge-danger" : "badge-warn"}`}
              style={{ fontSize: "0.86rem", padding: "4px 12px" }}
            >
              <Clock size={14} /> {secondsLeft}s left
            </span>
          </div>

          <div className="question-hero">
            <div className="row-between">
              <span className="badge">{selectedBank?.short_label}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => voice.speakText(questions[currentIdx])}
                disabled={!voice.ttsSupported}
              >
                <Volume2 size={14} /> Replay
              </button>
            </div>
            <p className="question-text">{questions[currentIdx]}</p>
          </div>

          <div className="card-muted row-between">
            <div className="row-gap">
              {voice.isListening ? (
                <button type="button" className="btn btn-danger btn-sm" onClick={voice.stopListening}>
                  <span className="pulse-dot" />
                  <MicOff size={14} /> Listening
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => voice.startListening(draft)}
                  disabled={!voice.sttSupported}
                >
                  <Mic size={14} /> Start Mic
                </button>
              )}
              {voice.isListening && (
                <span className="row-gap subtle" style={{ gap: 6 }}>
                  Mic:
                  <span className="mic-meter-track">
                    <span className="mic-meter-fill" style={{ width: `${micLevel}%` }} />
                  </span>
                </span>
              )}
            </div>

            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={() => commitCurrentAndAdvance(false)}
            >
              {currentIdx + 1 >= questions.length ? "Finish Sprint" : "Next Question"}
              <ArrowRight size={14} />
            </button>
          </div>

          <textarea
            className="textarea"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Speak naturally or type quickly before the timer hits zero..."
          />
        </div>
      )}

      {stage === "summary" && (
        <div className="stack">
          <div className="grid-4">
            <div className="card">
              <div className="subtle">Questions Drilled</div>
              <div className="score-value">{results.length}</div>
              <div className="subtle">0 Gemini API calls used</div>
            </div>
            <div className="card">
              <div className="subtle">Avg Words / Answer</div>
              <div className="score-value">{avgWords}</div>
              <div className="subtle">F-1 target: 20–40 words</div>
            </div>
            <div className="card">
              <div className="subtle">Filler Words</div>
              <div className="score-value" style={{ color: totalFillers > 3 ? "#d97706" : "#059669" }}>
                {totalFillers}
              </div>
            </div>
            <div className="card">
              <div className="subtle">Long Pauses (≥ 2s)</div>
              <div className="score-value">{totalPauses}</div>
            </div>
          </div>

          <div className="card stack">
            <div className="row-between">
              <h3 className="section-title" style={{ margin: 0 }}>
                Sprint Review — Click Any Answer to Get Human Coaching
              </h3>
              <button type="button" className="btn btn-primary btn-sm" onClick={startDrill}>
                <Play size={14} /> Run Another Sprint
              </button>
            </div>

            {results.map((r, i) => (
              <div key={i} className="card-muted stack" style={{ gap: 6 }}>
                <div className="row-between">
                  <strong style={{ fontSize: "0.9rem" }}>
                    {i + 1}. {r.question}
                  </strong>
                  <div className="row-gap">
                    <span className="badge">{r.wordCount} words</span>
                    <span className="badge">{r.durationSec}s</span>
                    {r.fillerCount > 0 && (
                      <span className="badge badge-warn">{r.fillerCount} fillers</span>
                    )}
                    {r.timedOut && <span className="badge badge-danger">Time up</span>}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        onCoachQuestion({
                          mode: modeId,
                          question: r.question,
                          roughAnswer: r.answer === "(No spoken or typed answer)" ? "" : r.answer,
                        })
                      }
                    >
                      <Sparkles size={13} /> Coach Answer
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: "0.87rem", color: "var(--ink-muted)" }}>{r.answer}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
