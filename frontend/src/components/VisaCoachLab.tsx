import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Mic,
  MicOff,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "../api/client";
import { useVoiceInterview } from "../hooks/useVoiceInterview";
import type { CandidateProfile, QuestionBank, VisaCoachCard } from "../types";

export interface CoachPrefill {
  mode?: string;
  question?: string;
  roughAnswer?: string;
  notes?: string;
}

interface VisaCoachLabProps {
  modes: QuestionBank[];
  profiles: CandidateProfile[];
  geminiConfigured: boolean;
  prefill?: CoachPrefill | null;
  onPrefillConsumed?: () => void;
}

const HIGH_STAKES_VISA_PROMPTS = [
  "Why were you refused last time, and what has genuinely changed since then?",
  "You are enrolled in an M.Tech — why do you also want a US Master's?",
  "What have you been doing since you graduated? Explain your timeline.",
  "Why did you choose this specific university and program?",
  "Who is sponsoring your education, and how will they pay for it?",
  "How can I be sure that you will return to your home country after graduation?",
];

export function VisaCoachLab({
  modes,
  profiles,
  geminiConfigured,
  prefill,
  onPrefillConsumed,
}: VisaCoachLabProps) {
  const [modeId, setModeId] = useState<string>(prefill?.mode || "f1_visa");
  const [question, setQuestion] = useState<string>(
    prefill?.question || HIGH_STAKES_VISA_PROMPTS[0]
  );
  const [notes, setNotes] = useState<string>(prefill?.notes || "");
  const [docName, setDocName] = useState<string | null>(null);
  const [roughAnswer, setRoughAnswer] = useState<string>(prefill?.roughAnswer || "");
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.mode) setModeId(prefill.mode);
    if (prefill.question) setQuestion(prefill.question);
    if (prefill.roughAnswer !== undefined) setRoughAnswer(prefill.roughAnswer);
    if (prefill.notes) setNotes(prefill.notes);
    onPrefillConsumed?.();
  }, [prefill, onPrefillConsumed]);
  const [activeCard, setActiveCard] = useState<VisaCoachCard | null>(null);
  const [savedCards, setSavedCards] = useState<VisaCoachCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drillTranscript, setDrillTranscript] = useState("");
  const [subMode, setSubMode] = useState<"coach" | "flashcards">("coach");
  const [fcQueue, setFcQueue] = useState<VisaCoachCard[]>([]);
  const [fcMastered, setFcMastered] = useState<number>(0);
  const [fcRevealed, setFcRevealed] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const startFlashcardSession = () => {
    if (savedCards.length === 0) return;
    setFcQueue([...savedCards]);
    setFcMastered(0);
    setFcRevealed(false);
    setSubMode("flashcards");
  };

  const selectedBank = modes.find((m) => m.id === modeId) || modes[0];
  const bankQuestions = selectedBank
    ? selectedBank.categories.flatMap((c) => c.questions)
    : [];

  const voice = useVoiceInterview({
    enabled: true,
    strictBrisk: false,
    maxAnswerSeconds: 45,
    maxAnswerWords: 120,
    interruptMessage: "",
    onTranscriptUpdate: (txt) => setDrillTranscript(txt),
  });

  const refreshSaved = useCallback(async () => {
    try {
      const cards = await api.listCoachCards();
      setSavedCards(cards);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    refreshSaved();
  }, [refreshSaved]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadDocument(file);
      setNotes(res.extracted_text);
      setDocName(res.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read file.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleCoach = async (customQuestion?: string) => {
    const q = (customQuestion ?? question).trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setDrillTranscript("");
    voice.stopListening();
    voice.stopSpeaking();
    try {
      const card = await api.suggestHumanAnswer({
        question: q,
        candidate_notes: notes,
        rough_answer: roughAnswer,
        mode: modeId,
      });
      setActiveCard(card);
      await refreshSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate coaching suggestion.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCard = async (id: string) => {
    try {
      await api.deleteCoachCard(id);
      if (activeCard?.id === id) setActiveCard(null);
      await refreshSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete card.");
    }
  };

  const drillWords = drillTranscript.trim() ? drillTranscript.trim().split(/\s+/).length : 0;
  const coachedWords = activeCard?.human_answer
    ? activeCard.human_answer.trim().split(/\s+/).length
    : 0;
  const estimatedSec = Math.max(4, Math.round((coachedWords / 145) * 60));
  const crossQuestionsList = activeCard
    ? activeCard.cross_questions && activeCard.cross_questions.length > 0
      ? activeCard.cross_questions
      : [activeCard.likely_follow_up]
    : [];

  return (
    <div className="stack">
      {!geminiConfigured && (
        <div className="alert alert-warn" style={{ marginBottom: 0 }}>
          <div>
            <strong>Gemini API key not configured yet.</strong> Add <code>GEMINI_API_KEY</code> to{" "}
            <code>interview_coach/backend/.env</code> and restart the backend to generate coached
            human answers.
          </div>
        </div>
      )}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="section-title">Visa & Interview Expert Coach — Answer Like a Real Human</h2>
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Learn what the officer is really checking, get an ultra-short conversational answer using{" "}
              <strong>only your true facts</strong>, and drill your saved playbook with flashcards.
            </p>
          </div>
          <div className="row-gap">
            <button
              type="button"
              className={`nav-tab ${subMode === "coach" ? "active" : ""}`}
              onClick={() => setSubMode("coach")}
            >
              Coach Question
            </button>
            <button
              type="button"
              className={`nav-tab ${subMode === "flashcards" ? "active" : ""}`}
              onClick={startFlashcardSession}
              disabled={savedCards.length === 0}
              title={savedCards.length === 0 ? "Save at least 1 coached card first" : "Practice saved cards with 0 API calls"}
            >
              Flashcard Drill ({savedCards.length})
            </button>
          </div>
        </div>

        {subMode === "flashcards" ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {fcQueue.length === 0 ? (
              <div className="alert alert-success" style={{ marginBottom: 0 }}>
                <CheckCircle2 size={18} />
                <div className="row-between" style={{ flex: 1 }}>
                  <span>
                    <strong>All {fcMastered} saved playbook cards nailed!</strong> Zero API calls used.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={startFlashcardSession}
                  >
                    Drill Again
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="row-between">
                  <span className="badge badge-accent">
                    Remaining: {fcQueue.length} · Nailed: {fcMastered}
                  </span>
                  <span className="badge badge-success">0 Gemini API calls</span>
                </div>

                <div className="question-hero">
                  <div className="row-between">
                    <span className="badge">Say your answer out loud in ≤ 15 seconds</span>
                    {voice.ttsSupported && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => voice.speakText(fcQueue[0].question)}
                      >
                        <Volume2 size={14} /> Hear Question
                      </button>
                    )}
                  </div>
                  <p className="question-text">{fcQueue[0].question}</p>
                </div>

                {!fcRevealed ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setFcRevealed(true)}
                  >
                    <Eye size={16} /> Reveal Talking Points & Human Answer
                  </button>
                ) : (
                  <div className="stack" style={{ gap: 12 }}>
                    <div className="rewrite-box">
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: 4 }}>
                        Human Spoken Reference:
                      </div>
                      <div style={{ fontSize: "1rem" }}>“{fcQueue[0].human_answer}”</div>
                    </div>

                    <div className="card-muted">
                      <div style={{ fontWeight: 700, fontSize: "0.84rem", marginBottom: 6 }}>
                        Key Talking Points:
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.86rem" }}>
                        {fcQueue[0].key_talking_points.map((pt, idx) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="row-between">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          const [current, ...rest] = fcQueue;
                          setFcQueue([...rest, current]);
                          setFcRevealed(false);
                        }}
                      >
                        Practice Again Later
                      </button>
                      <button
                        type="button"
                        className="btn btn-success"
                        onClick={() => {
                          setFcQueue((prev) => prev.slice(1));
                          setFcMastered((m) => m + 1);
                          setFcRevealed(false);
                        }}
                      >
                        <CheckCircle2 size={15} /> Nailed It → Next Card
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <>

        <div className="row-gap" style={{ marginBottom: 14 }}>
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`nav-tab ${m.id === modeId ? "active" : ""}`}
              onClick={() => {
                setModeId(m.id);
                const firstQ = m.categories[0]?.questions[0];
                if (firstQ) setQuestion(firstQ);
              }}
            >
              {m.short_label}
            </button>
          ))}
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="grid-2">
          <div className="stack" style={{ gap: 12 }}>
            <div>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}>
                Pick a Hard Question (or type any question below)
              </label>
              <select
                className="select"
                value={bankQuestions.includes(question) ? question : ""}
                onChange={(e) => {
                  if (e.target.value) setQuestion(e.target.value);
                }}
              >
                <option value="">-- Choose from {selectedBank?.short_label} question bank --</option>
                {selectedBank?.categories.map((cat) => (
                  <optgroup key={cat.name} label={cat.name}>
                    {cat.questions.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {modeId === "f1_visa" && (
              <div>
                <div className="subtle" style={{ marginBottom: 5 }}>
                  Quick-pick toughest F-1 questions:
                </div>
                <div className="chip-row">
                  {HIGH_STAKES_VISA_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className={`badge ${question === q ? "badge-accent" : ""}`}
                      style={{ cursor: "pointer", padding: "4px 9px" }}
                      onClick={() => setQuestion(q)}
                    >
                      {q.length > 48 ? q.slice(0, 48) + "…" : q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="coach-question"
                style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}
              >
                Exact Question to Coach
              </label>
              <input
                id="coach-question"
                className="input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Type any visa or interview question..."
              />
            </div>

            <div>
              <label
                htmlFor="coach-rough"
                style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}
              >
                Your Rough Answer / Bullet Points (optional — messy is totally fine!)
              </label>
              <textarea
                id="coach-rough"
                className="textarea"
                rows={4}
                value={roughAnswer}
                onChange={(e) => setRoughAnswer(e.target.value)}
                placeholder="Write what you actually want to say in plain words or rough bullets — the coach will shape it into calm, natural spoken English without inventing facts..."
              />
            </div>
          </div>

          <div className="stack" style={{ gap: 12 }}>
            <div className="row-between">
              <label
                htmlFor="coach-notes"
                style={{ fontSize: "0.84rem", fontWeight: 600 }}
              >
                Your Real Facts / Resume / DS-160 Notes
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md"
                  onChange={handleUpload}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={13} />
                  {uploading ? "Reading..." : docName ? docName : "Upload PDF/TXT"}
                </button>
              </div>
            </div>

            {profiles.length > 0 && (
              <div className="row-gap" style={{ gap: 6 }}>
                <span className="subtle row-gap" style={{ gap: 4 }}>
                  <Bookmark size={12} /> Load vault:
                </span>
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="badge badge-accent"
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      setNotes(p.notes);
                      setDocName(p.document_name || p.name);
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}

            <textarea
              id="coach-notes"
              className="textarea"
              rows={9}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Paste your real timeline, university, courses, work history, sponsor details, etc. Anything missing will stay as [bracketed placeholders] — the coach will never invent facts."
            />

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%", padding: "11px 16px" }}
              onClick={() => handleCoach()}
              disabled={loading || !question.trim()}
            >
              <Sparkles size={16} />
              {loading
                ? "Coaching a Natural Human Answer (1 Gemini call)..."
                : "Suggest How to Answer Like a Real Human"}
            </button>

            <div className="subtle row-gap" style={{ justifyContent: "center" }}>
              <ShieldCheck size={14} color="#059669" />
              <span>Practice-only coach · Strictly grounded in your real facts</span>
            </div>
          </div>
        </div>
          </>
        )}
      </div>

      {/* Coached Human Answer Output */}
      {activeCard && (
        <div className="card stack">
          <div className="row-between">
            <div>
              <span className="badge badge-accent">Human Coach Playbook Card</span>
              <h3 className="section-title" style={{ marginTop: 6, marginBottom: 0 }}>
                “{activeCard.question}”
              </h3>
            </div>
            <div className="row-gap">
              {voice.ttsSupported && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    voice.isSpeaking
                      ? voice.stopSpeaking()
                      : voice.speakText(activeCard.human_answer)
                  }
                >
                  {voice.isSpeaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  {voice.isSpeaking ? "Stop Audio" : "Listen How It Sounds"}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setQuestion(activeCard.likely_follow_up);
                  setRoughAnswer("");
                  handleCoach(activeCard.likely_follow_up);
                }}
                disabled={loading}
              >
                Coach Follow-Up <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {activeCard.retry_notice && (
            <div className="alert alert-info" style={{ marginBottom: 0 }}>
              <Sparkles size={15} />
              <span>{activeCard.retry_notice}</span>
            </div>
          )}

          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            <Eye size={17} />
            <div>
              <strong>What the Officer / Interviewer Is Actually Checking:</strong>{" "}
              {activeCard.what_officer_actually_checks}
            </div>
          </div>

          <div className="rewrite-box">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: "0.84rem" }}>
                Ultra-Short Human Spoken Answer (1–2 sentences, only your facts):
              </strong>
              <div className="row-gap" style={{ gap: 6 }}>
                <span className="badge badge-success">
                  {coachedWords} words · ~{estimatedSec}s spoken
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(activeCard.human_answer);
                      setCopiedAnswer(true);
                      setTimeout(() => setCopiedAnswer(false), 1800);
                    } catch {
                      // Ignore
                    }
                  }}
                >
                  {copiedAnswer ? <Check size={12} /> : <Copy size={12} />}
                  {copiedAnswer ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div style={{ fontSize: "1.05rem", lineHeight: 1.55, fontWeight: 500 }}>
              “{activeCard.human_answer}”
            </div>
          </div>

          <div className="grid-2">
            <div className="card-muted">
              <div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: 8 }}>
                Remember These Points (Not a Script)
              </div>
              <div className="stack" style={{ gap: 8 }}>
                {activeCard.key_talking_points.map((pt, i) => (
                  <div key={i} className="row-gap" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                    <CheckCircle2 size={15} color="#059669" style={{ marginTop: 3, flexShrink: 0 }} />
                    <span style={{ fontSize: "0.87rem" }}>{pt}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-muted">
              <div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: 8 }}>
                Robotic / Memorized Phrases to Avoid
              </div>
              <div className="stack" style={{ gap: 8 }}>
                {activeCard.robotic_phrases_to_avoid.map((item, i) => (
                  <div key={i} className="row-gap" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                    <AlertTriangle size={15} color="#d97706" style={{ marginTop: 3, flexShrink: 0 }} />
                    <span style={{ fontSize: "0.87rem" }}>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card-muted stack" style={{ gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
                Likely Rapid Cross-Questions (“Why this? Why not…?”)
              </div>
              {crossQuestionsList.map((cq, idx) => (
                <div key={idx} className="row-between" style={{ gap: 8 }}>
                  <span style={{ fontSize: "0.87rem", color: "#111827", flex: 1 }}>
                    {idx + 1}. “{cq}”
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setQuestion(cq);
                      setRoughAnswer("");
                      handleCoach(cq);
                    }}
                    disabled={loading}
                  >
                    Coach <ArrowRight size={13} />
                  </button>
                </div>
              ))}
            </div>
            <div className="card-muted">
              <div style={{ fontWeight: 700, fontSize: "0.85rem", marginBottom: 4 }}>
                Human Delivery Tip
              </div>
              <div style={{ fontSize: "0.88rem", color: "#374151" }}>{activeCard.delivery_tip}</div>
              <div className="subtle" style={{ marginTop: 10 }}>
                Counter rule: answer in 10–15 seconds, then stop and wait for the officer&apos;s next
                cross-question.
              </div>
            </div>
          </div>

          {/* Free In-Browser Voice Rehearsal (0 API calls) */}
          <div className="card-muted stack" style={{ gap: 8 }}>
            <div className="row-between">
              <div>
                <strong style={{ fontSize: "0.86rem" }}>
                  Practice Saying It Out Loud in Your Own Words (0 API calls)
                </strong>
                <div className="subtle">
                  Speak naturally using the talking points above — check your length and pace.
                </div>
              </div>
              {voice.isListening ? (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={voice.stopListening}
                >
                  <span className="pulse-dot" />
                  <MicOff size={14} /> Stop ({voice.speakingSeconds}s)
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setDrillTranscript("");
                    voice.resetTurnVoiceMetrics();
                    voice.startListening("");
                  }}
                  disabled={!voice.sttSupported}
                >
                  <Mic size={14} /> Rehearse by Voice
                </button>
              )}
            </div>

            {drillTranscript && (
              <div
                style={{
                  background: "#fff",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: "10px 12px",
                  fontSize: "0.88rem",
                }}
              >
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <span className="subtle">What you said:</span>
                  <span className={`badge ${modeId === "f1_visa" && drillWords > 45 ? "badge-warn" : "badge-success"}`}>
                    {drillWords} words · {voice.speakingSeconds}s
                    {modeId === "f1_visa" ? " (target ≤ 15s / 45w)" : ""}
                  </span>
                </div>
                <div>{drillTranscript}</div>
              </div>
            )}
          </div>

          <div className="subtle">{activeCard.factuality_notice}</div>
        </div>
      )}

      {/* Saved Personal Playbook */}
      {savedCards.length > 0 && (
        <div className="card">
          <h3 className="section-title row-gap" style={{ marginBottom: 12 }}>
            <BookmarkCheck size={18} color="#2563eb" /> Saved Personal Answer Playbook ({savedCards.length})
          </h3>
          <div className="stack" style={{ gap: 10 }}>
            {savedCards.map((card) => (
              <div key={card.id} className="card-muted row-between">
                <div
                  style={{ cursor: "pointer", flex: 1 }}
                  onClick={() => setActiveCard(card)}
                >
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{card.question}</div>
                  <div className="subtle" style={{ marginTop: 2 }}>
                    “{card.human_answer.slice(0, 120)}
                    {card.human_answer.length > 120 ? "…" : ""}”
                  </div>
                </div>
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveCard(card)}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    title="Delete saved answer"
                    onClick={() => handleDeleteCard(card.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
