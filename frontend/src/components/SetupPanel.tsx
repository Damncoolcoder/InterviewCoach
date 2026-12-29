import { useRef, useState } from "react";
import {
  Bookmark,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  MessageSquare,
  Mic,
  Play,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api/client";
import { F1ReadinessChecklist } from "./F1ReadinessChecklist";
import { PreFlightCheck } from "./PreFlightCheck";
import type {
  CandidateProfile,
  InteractionMode,
  QuestionBank,
  StrictnessLevel,
} from "../types";

interface SetupPanelProps {
  modes: QuestionBank[];
  profiles: CandidateProfile[];
  geminiConfigured: boolean;
  voiceEnabled?: boolean;
  webcamEnabled?: boolean;
  onSaveProfile: (payload: {
    name: string;
    mode: string;
    notes: string;
    documentName: string | null;
  }) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onStartSession: (params: {
    mode: string;
    candidateNotes: string;
    documentName: string | null;
    interactionMode: InteractionMode;
    strictness: StrictnessLevel;
    maxQuestions: number;
  }) => Promise<void>;
  starting: boolean;
}

export function SetupPanel({
  modes,
  profiles,
  geminiConfigured,
  voiceEnabled = false,
  webcamEnabled = false,
  onSaveProfile,
  onDeleteProfile,
  onStartSession,
  starting,
}: SetupPanelProps) {
  const [selectedModeId, setSelectedModeId] = useState<string>(modes[0]?.id || "f1_visa");
  const [interactionMode, setInteractionMode] = useState<InteractionMode>("text");
  const [strictness, setStrictness] = useState<StrictnessLevel>(
    modes[0]?.strict_brisk ? "strict" : "realistic"
  );
  const [notes, setNotes] = useState("");
  const [docName, setDocName] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [maxQuestions, setMaxQuestions] = useState<number>(modes[0]?.recommended_questions || 6);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedMode = modes.find((m) => m.id === selectedModeId) || modes[0];

  const handleSaveCurrentProfile = async () => {
    if (!notes.trim()) return;
    const label =
      profileName.trim() || docName || `${selectedMode?.short_label || "Interview"} Notes`;
    setSavingProfile(true);
    setUploadError(null);
    try {
      await onSaveProfile({
        name: label,
        mode: selectedMode?.id || "f1_visa",
        notes: notes.trim(),
        documentName: docName,
      });
      setProfileName("");
      setUploadNotice(`Saved "${label}" to your local Profile Vault.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectMode = (mode: QuestionBank) => {
    setSelectedModeId(mode.id);
    setMaxQuestions(mode.recommended_questions);
    setStrictness(mode.strict_brisk ? "strict" : "realistic");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    try {
      const result = await api.uploadDocument(file);
      setNotes(result.extracted_text);
      setDocName(result.filename);
      setUploadNotice(
        `Loaded ${result.filename} (${result.char_count.toLocaleString()} chars)${
          result.truncated ? " — trimmed to fit free-tier token budget." : "."
        }`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not read file.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleStart = async () => {
    if (!selectedMode) return;
    await onStartSession({
      mode: selectedMode.id,
      candidateNotes: notes,
      documentName: docName,
      interactionMode,
      strictness,
      maxQuestions,
    });
  };

  return (
    <div className="stack">
      {!geminiConfigured && (
        <div className="alert alert-warn">
          <div>
            <strong>Gemini API key not configured yet.</strong> Open{" "}
            <code>interview_coach/backend/.env</code>, paste your free key from{" "}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              Google AI Studio
            </a>{" "}
            into <code>GEMINI_API_KEY=...</code>, and restart the backend server. The key stays
            strictly on your backend and never reaches the browser.
          </div>
        </div>
      )}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title">1. Choose Interview Mode</h2>
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Each mode loads an editable JSON question bank from{" "}
              <code>backend/question_banks/</code>.
            </p>
          </div>
          <span className="badge badge-accent">
            Budget: {maxQuestions} Q + 1 Report = {maxQuestions + 1} API calls max
          </span>
        </div>

        <div className="grid-4">
          {modes.map((m) => {
            const isSelected = m.id === selectedMode?.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`mode-card ${isSelected ? "selected" : ""}`}
                onClick={() => handleSelectMode(m)}
              >
                <div className="mode-card-header">
                  <span className="mode-card-title">{m.short_label}</span>
                  {m.strict_brisk && <span className="badge badge-warn">Strict · ~2m</span>}
                </div>
                <p className="mode-card-desc">{m.description}</p>
                <span className="subtle" style={{ marginTop: "auto" }}>
                  {m.categories.reduce((acc, c) => acc + c.questions.length, 0)} bank questions
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div>
            <h2 className="section-title">2. Upload Resume or Prep Notes</h2>
            <p className="section-sub">
              Upload a PDF, TXT, or Markdown file — or paste your notes below. The interviewer
              follows up based strictly on your real facts and flags any contradictions.
            </p>

            <div className="upload-box">
              <div className="row-gap">
                <FileText size={18} color="#2563eb" />
                <div>
                  <div style={{ fontSize: "0.88rem", fontWeight: 600 }}>
                    {docName ? docName : "No file uploaded (optional)"}
                  </div>
                  <div className="subtle">Supports .pdf, .txt, .md (max 5 MB)</div>
                </div>
              </div>
              <div className="row-gap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md"
                  onChange={handleFileChange}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={14} />
                  {uploading ? "Extracting..." : "Upload File"}
                </button>
                {notes && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setNotes("");
                      setDocName(null);
                      setUploadNotice(null);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {uploadError && (
              <div className="alert alert-danger" style={{ marginTop: 10, marginBottom: 0 }}>
                {uploadError}
              </div>
            )}
            {uploadNotice && (
              <div className="alert alert-success" style={{ marginTop: 10, marginBottom: 0 }}>
                <CheckCircle2 size={16} />
                <span>{uploadNotice}</span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="candidate-notes"
              style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: 6 }}
            >
              Resume / Notes Text (editable before starting)
            </label>
            <textarea
              id="candidate-notes"
              className="textarea"
              rows={8}
              placeholder="Paste your resume, DS-160 timeline, university details, sponsor facts, or project bullet points here..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <div className="row-between" style={{ marginTop: 8 }}>
              <span className="subtle">
                {notes.length.toLocaleString()} characters · Never invents missing facts
              </span>
              {notes.trim().length > 0 && (
                <div className="row-gap" style={{ gap: 6 }}>
                  <input
                    className="input"
                    style={{ width: 170, padding: "5px 8px", fontSize: "0.8rem" }}
                    placeholder="Profile label..."
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSaveCurrentProfile}
                    disabled={savingProfile}
                  >
                    <Save size={13} /> {savingProfile ? "Saving..." : "Save to Vault"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {profiles.length > 0 && (
            <div className="card-muted stack" style={{ gap: 8 }}>
              <div className="row-gap" style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                <Bookmark size={14} color="#2563eb" /> Saved Profile Vault (1-Click Load)
              </div>
              <div className="chip-row">
                {profiles.map((p) => (
                  <div key={p.id} className="row-gap" style={{ gap: 3 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setNotes(p.notes);
                        setDocName(p.document_name || p.name);
                        setUploadNotice(`Loaded saved profile "${p.name}".`);
                      }}
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      style={{ padding: "5px 7px" }}
                      title="Delete saved profile"
                      onClick={() => onDeleteProfile(p.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="card stack">
          <div>
            <h2 className="section-title">3. Practice Style & Session Settings</h2>
            <p className="section-sub">
              Practice in text, add browser Web Speech voice, or enable local-only MediaPipe webcam
              signals.
            </p>

            <div className="stack" style={{ gap: 10 }}>
              <button
                type="button"
                className={`mode-card ${interactionMode === "text" ? "selected" : ""}`}
                onClick={() => setInteractionMode("text")}
              >
                <div className="mode-card-header">
                  <span className="row-gap" style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                    <MessageSquare size={16} /> Text Mode
                  </span>
                  <span className="badge badge-success">Available</span>
                </div>
                <p className="mode-card-desc">
                  Type answers one question at a time. Great for tightening facts, dates, and concise
                  phrasing.
                </p>
              </button>

              <button
                type="button"
                className={`mode-card ${interactionMode === "voice" ? "selected" : ""}`}
                onClick={() => voiceEnabled && setInteractionMode("voice")}
                disabled={!voiceEnabled}
                style={!voiceEnabled ? { opacity: 0.6, cursor: "not-allowed" } : undefined}
              >
                <div className="mode-card-header">
                  <span className="row-gap" style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                    <Mic size={16} /> Voice Mode (Web Speech API)
                  </span>
                  <span className={`badge ${voiceEnabled ? "badge-success" : ""}`}>
                    {voiceEnabled ? "Best in Chrome" : "Stage 2"}
                  </span>
                </div>
                <p className="mode-card-desc">
                  Interviewer speaks each question aloud; you answer by voice with live WPM, filler,
                  and long-pause tracking.
                </p>
              </button>

              <button
                type="button"
                className={`mode-card ${interactionMode === "voice_webcam" ? "selected" : ""}`}
                onClick={() => webcamEnabled && setInteractionMode("voice_webcam")}
                disabled={!webcamEnabled}
                style={!webcamEnabled ? { opacity: 0.6, cursor: "not-allowed" } : undefined}
              >
                <div className="mode-card-header">
                  <span className="row-gap" style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                    <Camera size={16} /> Voice + Webcam Body Language (MediaPipe)
                  </span>
                  <span className={`badge ${webcamEnabled ? "badge-success" : ""}`}>
                    {webcamEnabled ? "100% On-Device" : "Stage 3"}
                  </span>
                </div>
                <p className="mode-card-desc">
                  Estimates rough eye contact, head movement, posture, and hand fidgeting in-browser.
                  Video never leaves your device.
                </p>
              </button>
            </div>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="row-between card-muted">
              <div className="row-gap">
                <Clock size={15} color="#4b5563" />
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Questions</div>
              </div>
              <select
                className="select"
                style={{ width: 88, padding: "6px 8px" }}
                value={maxQuestions}
                onChange={(e) => setMaxQuestions(Number(e.target.value))}
              >
                {[3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} Qs
                  </option>
                ))}
              </select>
            </div>

            <div className="row-between card-muted">
              <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Strictness</div>
              <select
                className="select"
                style={{ width: 148, padding: "6px 8px" }}
                value={strictness}
                onChange={(e) => setStrictness(e.target.value as StrictnessLevel)}
              >
                <option value="gentle">Gentle Warm-Up</option>
                <option value="realistic">Realistic Standard</option>
                <option value="strict">Strict Cross-Examiner</option>
              </select>
            </div>
          </div>

          {selectedMode && (
            <div className="card-muted">
              <div style={{ fontSize: "0.84rem", fontWeight: 700, marginBottom: 6 }}>
                {selectedMode.short_label} Practice Tips
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.82rem", color: "#374151" }}>
                {selectedMode.tips.map((tip, i) => (
                  <li key={i} style={{ marginBottom: 3 }}>
                    {tip}
                  </li>
                ))}
              </ul>
              {selectedMode.research_topics.length > 0 && (
                <>
                  <div
                    style={{
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      marginTop: 10,
                      marginBottom: 4,
                      color: "#374151",
                    }}
                  >
                    Key Topics to Know Cold:
                  </div>
                  <div className="chip-row">
                    {selectedMode.research_topics.map((topic, i) => (
                      <span key={i} className="badge">
                        {topic}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%", padding: "12px 18px", fontSize: "0.96rem" }}
            onClick={handleStart}
            disabled={starting || !selectedMode}
          >
            <Play size={16} />
            {starting
              ? "Starting Interview (1 Gemini call)..."
              : `Start ${selectedMode?.short_label || ""} Mock Interview`}
          </button>

          <div className="subtle row-gap" style={{ justifyContent: "center" }}>
            <ShieldCheck size={14} color="#059669" />
            <span>Practice-only studio. No screen hiding, overlays, or live interview help.</span>
          </div>
        </div>
      </div>

      <PreFlightCheck />
      {selectedMode?.id === "f1_visa" && <F1ReadinessChecklist />}
    </div>
  );
}
