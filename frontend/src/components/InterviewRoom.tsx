import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAudioSelfPlayback } from "../hooks/useAudioSelfPlayback";
import { useBodyLanguage } from "../hooks/useBodyLanguage";
import { useVoiceInterview } from "../hooks/useVoiceInterview";
import type { BodyLanguageSummary, QuestionBank, SessionResponse } from "../types";

interface InterviewRoomProps {
  session: SessionResponse;
  modeBank?: QuestionBank;
  submitting: boolean;
  finishing: boolean;
  error: string | null;
  onSubmitAnswer: (payload: {
    answer: string;
    answerDurationSec?: number;
    longPauseCount?: number;
    interrupted?: boolean;
    finishAfter?: boolean;
    bodyLanguage?: BodyLanguageSummary | null;
  }) => Promise<void>;
  onFinishSession: (bodyLanguage?: BodyLanguageSummary | null) => Promise<void>;
}

const LIVE_FILLER_REGEX =
  /\b(?:um+|uh+|erm+|like|you\s+know|i\s+mean|basically|actually|literally|sort\s+of|kind\s+of|okay\s+so)\b/gi;

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export function InterviewRoom({
  session,
  modeBank,
  submitting,
  finishing,
  error,
  onSubmitAnswer,
  onFinishSession,
}: InterviewRoomProps) {
  const [draft, setDraft] = useState("");
  const [elapsedSessionSec, setElapsedSessionSec] = useState(0);
  const [questionStartMs, setQuestionStartMs] = useState<number>(Date.now());
  const [interruptBanner, setInterruptBanner] = useState<string | null>(null);
  const [autoListenAfterSpeak, setAutoListenAfterSpeak] = useState<boolean>(true);
  // Default OFF so MediaRecorder never fights Chrome's SpeechRecognition for the Windows microphone
  const [recordSelfAudio, setRecordSelfAudio] = useState<boolean>(false);
  const [oneSecPauseCue, setOneSecPauseCue] = useState<boolean>(Boolean(modeBank?.strict_brisk));
  const [pausingBeforeMic, setPausingBeforeMic] = useState<boolean>(false);
  const [showWebcamPanel, setShowWebcamPanel] = useState<boolean>(
    session.interaction_mode === "voice_webcam"
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pauseTimerRef = useRef<number | null>(null);

  const isVoiceMode =
    session.interaction_mode === "voice" || session.interaction_mode === "voice_webcam";
  const isWebcamMode = session.interaction_mode === "voice_webcam" || showWebcamPanel;
  const currentTurn = session.turns[session.turns.length - 1];
  const answeredTurns = session.turns.filter((t) => t.answer && t.answer.trim() !== "");
  const waitingForAnswer = Boolean(currentTurn && !currentTurn.answer);
  const isStrictVisa = Boolean(modeBank?.strict_brisk);
  const targetSec = modeBank?.target_duration_seconds ?? 300;
  const remainingSec = Math.max(0, targetSec - elapsedSessionSec);
  const maxWords = modeBank?.max_answer_words ?? 200;
  const maxAnswerSeconds = modeBank?.max_answer_seconds ?? 90;

  const bodyLang = useBodyLanguage(isWebcamMode);

  // Auto-start webcam when entering Voice + Webcam mode
  useEffect(() => {
    if (session.interaction_mode === "voice_webcam") {
      bodyLang.startCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.interaction_mode]);

  const voice = useVoiceInterview({
    enabled: isVoiceMode,
    strictBrisk: isStrictVisa,
    maxAnswerSeconds,
    maxAnswerWords: maxWords,
    interruptMessage:
      modeBank?.interrupt_message || "Keep it brief — let's move on to the next question.",
    onTranscriptUpdate: (fullText) => setDraft(fullText),
    onInterrupted: (reason) => setInterruptBanner(reason),
  });

  const audioPlayback = useAudioSelfPlayback();

  // Mirror voice listening state to local-only MediaRecorder for self-playback
  useEffect(() => {
    if (!isVoiceMode || !recordSelfAudio || !currentTurn) {
      audioPlayback.stopRecordingAudio();
      return;
    }
    if (voice.isListening) {
      audioPlayback.startRecordingAudio(currentTurn.turn_index);
    } else {
      audioPlayback.stopRecordingAudio();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.isListening, isVoiceMode, recordSelfAudio, currentTurn?.turn_index]);

  const wordCount = draft.trim() ? draft.trim().split(/\s+/).length : 0;
  const liveFillerCount = draft.trim() ? (draft.match(LIVE_FILLER_REGEX) || []).length : 0;
  const liveWpm =
    isVoiceMode && voice.speakingSeconds >= 2 && wordCount > 0
      ? Math.round((wordCount / voice.speakingSeconds) * 60)
      : null;
  const overWordLimit = isStrictVisa && wordCount > maxWords;

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSessionSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.id]);

  // Reset turn state and speak each new question aloud in Voice Mode
  useEffect(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setPausingBeforeMic(false);
    setDraft("");
    setInterruptBanner(null);
    setQuestionStartMs(Date.now());
    voice.resetTurnVoiceMetrics();

    if (isVoiceMode && waitingForAnswer && currentTurn?.question) {
      voice.speakText(currentTurn.question, () => {
        if (autoListenAfterSpeak && voice.sttSupported) {
          if (oneSecPauseCue) {
            setPausingBeforeMic(true);
            pauseTimerRef.current = window.setTimeout(() => {
              setPausingBeforeMic(false);
              voice.startListening("");
            }, 1000);
          } else {
            voice.startListening("");
          }
        }
      });
    } else {
      textareaRef.current?.focus();
    }
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTurn?.turn_index, currentTurn?.question]);

  const handleSend = async (finishAfter: boolean) => {
    const clean = draft.trim();
    if (!clean) return;
    voice.stopListening();
    voice.stopSpeaking();

    const durationSec =
      isVoiceMode && voice.speakingSeconds > 0
        ? voice.speakingSeconds
        : Math.max(1, (Date.now() - questionStartMs) / 1000);

    const latestBody = isWebcamMode ? bodyLang.getLatestSummary() : null;
    if (finishAfter && isWebcamMode) {
      bodyLang.stopCamera();
    }

    await onSubmitAnswer({
      answer: clean,
      answerDurationSec: Number(durationSec.toFixed(1)),
      longPauseCount: voice.longPauseCount,
      interrupted: voice.wasInterrupted || overWordLimit,
      finishAfter,
      bodyLanguage: latestBody,
    });
  };

  const isLastQuestion = currentTurn && currentTurn.turn_index >= session.max_questions;

  return (
    <div className="stack">
      <div className="card">
        <div className="row-between">
          <div className="row-gap">
            <span className="badge badge-accent">{session.mode_name}</span>
            <span className="badge">
              Mode: {session.interaction_mode.replace("_", " + ")}
            </span>
            <span className="badge">
              Question {currentTurn?.turn_index ?? 1} of {session.max_questions}
            </span>
            <span className="badge">API calls: {session.api_calls_used}</span>
            {session.document_name && (
              <span className="badge">Notes: {session.document_name}</span>
            )}
          </div>

          <div className="row-gap">
            <span
              className={`badge ${
                isStrictVisa && remainingSec <= 45 ? "badge-danger" : "badge-warn"
              }`}
            >
              <Clock size={13} />
              {isStrictVisa
                ? `Visa Timer: ${formatClock(remainingSec)} left`
                : `Elapsed: ${formatClock(elapsedSessionSec)}`}
            </span>

            {!isWebcamMode && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowWebcamPanel(true)}
              >
                <Camera size={14} /> Add Webcam
              </button>
            )}

            {answeredTurns.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  voice.stopListening();
                  voice.stopSpeaking();
                  const latestBody = isWebcamMode ? bodyLang.getLatestSummary() : null;
                  if (isWebcamMode) bodyLang.stopCamera();
                  onFinishSession(latestBody);
                }}
                disabled={submitting || finishing}
              >
                <Flag size={14} />
                {finishing ? "Generating Report..." : "End & Report"}
              </button>
            )}
          </div>
        </div>
      </div>

      {isVoiceMode && (!voice.sttSupported || !voice.ttsSupported) && (
        <div className="alert alert-warn" style={{ marginBottom: 0 }}>
          <AlertTriangle size={16} />
          <span>
            Web Speech API works best in <strong>Google Chrome</strong> or Microsoft Edge. Your
            current browser has limited voice support — you can still type or edit answers below.
          </span>
        </div>
      )}

      {voice.voiceError && (
        <div className="alert alert-warn" style={{ marginBottom: 0 }}>
          <AlertTriangle size={16} />
          <span>{voice.voiceError}</span>
        </div>
      )}

      {session.retry_notice && (
        <div className="alert alert-info" style={{ marginBottom: 0 }}>
          <Sparkles size={16} />
          <span>{session.retry_notice}</span>
        </div>
      )}

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: 0 }}>
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {isWebcamMode && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div className="row-gap">
              <Camera size={17} color="#2563eb" />
              <strong style={{ fontSize: "0.94rem" }}>
                On-Device Body Language Practice Signals (MediaPipe)
              </strong>
              <span className="badge badge-success">
                <ShieldCheck size={12} /> Video never leaves your device
              </span>
              {bodyLang.trackingStatus === "tracking" && (
                <span className="badge badge-accent">
                  Tracking live ({bodyLang.summary.samples_count} frames
                  {bodyLang.delegateUsed ? ` · ${bodyLang.delegateUsed}` : ""})
                </span>
              )}
              {bodyLang.trackingStatus === "no_face" && (
                <span className="badge badge-warn">Center face in camera</span>
              )}
              {bodyLang.trackingStatus === "loading" && (
                <span className="badge">Loading local MediaPipe...</span>
              )}
            </div>
            <div className="row-gap">
              {bodyLang.cameraActive ? (
                <>
                  <label className="row-gap subtle" style={{ cursor: "pointer", gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={bodyLang.showOverlay}
                      onChange={(e) => bodyLang.setShowOverlay(e.target.checked)}
                    />
                    Landmark dots
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={bodyLang.stopCamera}
                  >
                    <CameraOff size={14} /> Stop Camera
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={bodyLang.startCamera}
                  disabled={bodyLang.loadingModels}
                >
                  <Camera size={14} />
                  {bodyLang.loadingModels ? "Loading MediaPipe..." : "Enable Webcam"}
                </button>
              )}
            </div>
          </div>

          {bodyLang.cameraError && (
            <div className="alert alert-warn" style={{ marginBottom: 10 }}>
              <AlertTriangle size={15} />
              <span>{bodyLang.cameraError}</span>
            </div>
          )}

          <div className="grid-2" style={{ alignItems: "center" }}>
            <div className="video-preview-wrap">
              <video ref={bodyLang.videoRef} autoPlay playsInline muted />
              <canvas ref={bodyLang.canvasRef} />
              {!bodyLang.cameraActive && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    color: "#cbd5e1",
                    fontSize: "0.85rem",
                    textAlign: "center",
                    padding: 16,
                  }}
                >
                  {bodyLang.loadingModels
                    ? "Loading on-device MediaPipe Face & Pose models..."
                    : "Click 'Enable Webcam' to track rough eye contact, head movement, posture & hand fidgeting locally."}
                </div>
              )}
            </div>

            <div className="stack" style={{ gap: 10 }}>
              <div className="grid-2" style={{ gap: 10 }}>
                <div className="card-muted">
                  <div className="subtle row-gap" style={{ gap: 4 }}>
                    <Eye size={13} /> Eye Contact
                  </div>
                  <div style={{ fontSize: "1.15rem", fontWeight: 700 }}>
                    {bodyLang.summary.samples_count > 0
                      ? `${bodyLang.summary.eye_contact_pct.toFixed(0)}%`
                      : "—"}
                  </div>
                </div>
                <div className="card-muted">
                  <div className="subtle">Head Movement</div>
                  <div style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                    {bodyLang.summary.head_movement_label}
                  </div>
                </div>
                <div className="card-muted">
                  <div className="subtle">Posture</div>
                  <div style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                    {bodyLang.summary.samples_count > 0
                      ? `${bodyLang.summary.posture_upright_pct.toFixed(0)}% (${bodyLang.summary.posture_label})`
                      : "Not measured"}
                  </div>
                </div>
                <div className="card-muted">
                  <div className="subtle">Hand Fidgeting</div>
                  <div style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                    {bodyLang.summary.hand_fidget_label}
                    {bodyLang.summary.samples_count > 0
                      ? ` (${bodyLang.summary.hand_fidget_events})`
                      : ""}
                  </div>
                </div>
              </div>
              <div className="subtle">{bodyLang.summary.disclaimer}</div>
            </div>
          </div>
        </div>
      )}

      {waitingForAnswer && currentTurn ? (
        <div className="card stack">
          <div className="question-hero">
            <div className="row-between">
              <div className="row-gap">
                <span className="badge badge-accent">
                  {currentTurn.is_follow_up
                    ? "Follow-up Question"
                    : `Question ${currentTurn.turn_index}`}
                </span>
                {currentTurn.topic && <span className="badge">{currentTurn.topic}</span>}
                {voice.isSpeaking && <span className="badge badge-success">Speaking...</span>}
                {pausingBeforeMic && (
                  <span className="badge badge-warn">Pause 1s… take a calm breath</span>
                )}
              </div>

              {isVoiceMode ? (
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => voice.speakText(currentTurn.question)}
                    disabled={!voice.ttsSupported || voice.muted}
                    title="Practice asking the officer to repeat calmly (0 API calls)"
                  >
                    <Volume2 size={14} /> “Could you please repeat that?”
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      if (!voice.muted) voice.stopSpeaking();
                      voice.setMuted(!voice.muted);
                    }}
                  >
                    {voice.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    {voice.muted ? "Muted" : "Audio On"}
                  </button>
                  <select
                    className="select"
                    style={{ width: 78, padding: "4px 6px", fontSize: "0.8rem" }}
                    value={voice.speechRate}
                    onChange={(e) => voice.setSpeechRate(Number(e.target.value))}
                    title="Interviewer voice speed"
                  >
                    <option value={0.9}>0.9x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.08}>1.1x</option>
                    <option value={1.2}>1.2x</option>
                  </select>
                </div>
              ) : (
                isStrictVisa && (
                  <span className="subtle">
                    1–2 short sentences (~10–15s · ≤ {maxWords} words)
                  </span>
                )
              )}
            </div>
            <p className="question-text">{currentTurn.question}</p>
          </div>

          {isVoiceMode && (
            <div className="card-muted row-between">
              <div className="row-gap">
                {voice.isListening ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={voice.stopListening}
                  >
                    <span className="pulse-dot" />
                    <MicOff size={16} /> Stop Recording ({voice.speakingSeconds}s
                    {isStrictVisa ? ` / ${maxAnswerSeconds}s` : ""})
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => voice.startListening(draft)}
                    disabled={!voice.sttSupported || submitting || finishing}
                  >
                    <Mic size={16} /> {draft.trim() ? "Resume Mic" : "Start Voice Answer"}
                  </button>
                )}

                <label className="row-gap subtle" style={{ cursor: "pointer", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={autoListenAfterSpeak}
                    onChange={(e) => setAutoListenAfterSpeak(e.target.checked)}
                  />
                  Auto-listen
                </label>

                <label
                  className="row-gap subtle"
                  style={{ cursor: "pointer", gap: 6 }}
                  title="Adds a calm 1-second pause cue before mic opens (consulate best practice)"
                >
                  <input
                    type="checkbox"
                    checked={oneSecPauseCue}
                    onChange={(e) => setOneSecPauseCue(e.target.checked)}
                  />
                  1s calm pause cue
                </label>

                {audioPlayback.supported && (
                  <label
                    className="row-gap subtle"
                    style={{ cursor: "pointer", gap: 6 }}
                    title="Saves temporary audio in browser memory so you can hear yourself back — never uploaded"
                  >
                    <input
                      type="checkbox"
                      checked={recordSelfAudio}
                      onChange={(e) => setRecordSelfAudio(e.target.checked)}
                    />
                    Self-playback audio
                  </label>
                )}

                {voice.isListening && (
                  <span
                    className={`badge ${
                      voice.speechStatus === "hearing_speech" ? "badge-success" : "badge-accent"
                    }`}
                  >
                    {voice.speechStatus === "hearing_speech"
                      ? "Hearing voice…"
                      : voice.speechStatus === "audio_ready"
                      ? "Mic ready — speak now"
                      : "Starting mic…"}
                  </span>
                )}

                <select
                  className="select"
                  style={{ width: 92, padding: "4px 6px", fontSize: "0.78rem" }}
                  value={voice.recognitionLang}
                  onChange={(e) => voice.setRecognitionLang(e.target.value)}
                  title="Speech recognition accent"
                >
                  <option value="en-IN">en-IN</option>
                  <option value="en-US">en-US</option>
                  <option value="en-GB">en-GB</option>
                </select>
              </div>

              <div className="row-gap">
                {liveWpm !== null && <span className="badge badge-accent">{liveWpm} WPM</span>}
                <span className={`badge ${liveFillerCount > 2 ? "badge-warn" : ""}`}>
                  Fillers: {liveFillerCount}
                </span>
                <span className={`badge ${voice.longPauseCount > 1 ? "badge-warn" : ""}`}>
                  Long pauses: {voice.longPauseCount}
                </span>
              </div>
            </div>
          )}

          {(interruptBanner || overWordLimit) && (
            <div className="alert alert-warn" style={{ marginBottom: 0 }}>
              <AlertTriangle size={16} />
              <span>
                <strong>Consulate Interruption:</strong> {modeBank?.interrupt_message}{" "}
                {interruptBanner ? `(${interruptBanner})` : `(${wordCount}/${maxWords} words)`}
              </span>
            </div>
          )}

          <div>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <label htmlFor="answer-box" style={{ fontSize: "0.86rem", fontWeight: 600 }}>
                {isVoiceMode ? "Live Transcript (editable before submitting)" : "Your Answer (Text Mode)"}
              </label>
              <span className="subtle">
                {wordCount} words
                {isStrictVisa ? ` / ${maxWords} target` : ""} · Ctrl+Enter to submit
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="answer-box"
              className="textarea"
              rows={5}
              placeholder={
                isVoiceMode
                  ? "Click 'Start Voice Answer' and speak naturally — or type directly here..."
                  : "Type your spoken-style answer here..."
              }
              value={draft}
              disabled={submitting || finishing}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && draft.trim()) {
                  e.preventDefault();
                  handleSend(Boolean(isLastQuestion));
                }
              }}
            />
          </div>

          <div className="row-between">
            <span className="subtle">
              One Gemini API call per follow-up question; one call for the final report.
            </span>
            <div className="row-gap">
              {!isLastQuestion && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!draft.trim() || submitting || finishing}
                  onClick={() => handleSend(true)}
                >
                  <CheckCircle2 size={15} />
                  {finishing ? "Finishing..." : "Submit & Finish Now"}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={!draft.trim() || submitting || finishing}
                onClick={() => handleSend(Boolean(isLastQuestion))}
              >
                <Send size={15} />
                {submitting
                  ? "Getting Follow-up..."
                  : isLastQuestion
                  ? "Submit Final Answer & Report"
                  : "Submit Answer"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card" style={{ textAlign: "center", padding: 32 }}>
          <h3 className="section-title">All questions answered!</h3>
          <p className="section-sub">
            Generate your final evaluation report (1 Gemini API call).
          </p>
          <button
            type="button"
            className="btn btn-success"
            onClick={() => {
              const latestBody = isWebcamMode ? bodyLang.getLatestSummary() : null;
              if (isWebcamMode) bodyLang.stopCamera();
              onFinishSession(latestBody);
            }}
            disabled={finishing}
          >
            <CheckCircle2 size={16} />
            {finishing ? "Generating Final Report..." : "Generate Final Report"}
          </button>
        </div>
      )}

      {answeredTurns.length > 0 && (
        <div className="card">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            Answered So Far ({answeredTurns.length})
          </h3>
          <div className="stack" style={{ gap: 10 }}>
            {[...answeredTurns].reverse().map((turn) => (
              <div key={turn.turn_index} className="card-muted">
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: "0.86rem" }}>
                    Q{turn.turn_index}: {turn.question}
                  </strong>
                  <div className="row-gap">
                    <span className="badge">{turn.word_count} words</span>
                    {turn.wpm && <span className="badge badge-accent">{turn.wpm} WPM</span>}
                    {turn.filler_count > 0 && (
                      <span className="badge badge-warn">{turn.filler_count} fillers</span>
                    )}
                    {turn.long_pause_count > 0 && (
                      <span className="badge badge-warn">{turn.long_pause_count} pauses</span>
                    )}
                    {turn.interrupted && <span className="badge badge-danger">Interrupted</span>}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--ink-muted)" }}>{turn.answer}</p>
                {audioPlayback.recordingsByTurn[turn.turn_index] && (
                  <div style={{ marginTop: 8 }}>
                    <audio
                      controls
                      src={audioPlayback.recordingsByTurn[turn.turn_index]}
                      style={{ height: 32, width: "100%", maxWidth: 340 }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
