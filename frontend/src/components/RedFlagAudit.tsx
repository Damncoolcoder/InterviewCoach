import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Calendar,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api/client";
import type { CandidateProfile, NotesAuditReport, QuestionBank } from "../types";

interface RedFlagAuditProps {
  modes: QuestionBank[];
  profiles: CandidateProfile[];
  geminiConfigured: boolean;
  onCoachQuestion: (params: { mode: string; question: string; notes: string }) => void;
}

export function RedFlagAudit({
  modes,
  profiles,
  geminiConfigured,
  onCoachQuestion,
}: RedFlagAuditProps) {
  const [modeId, setModeId] = useState<string>("f1_visa");
  const [notes, setNotes] = useState<string>("");
  const [docName, setDocName] = useState<string | null>(null);
  const [activeAudit, setActiveAudit] = useState<NotesAuditReport | null>(null);
  const [savedAudits, setSavedAudits] = useState<NotesAuditReport[]>([]);
  const [running, setRunning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshAudits = useCallback(async () => {
    try {
      const list = await api.listAudits();
      setSavedAudits(list);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    refreshAudits();
  }, [refreshAudits]);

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

  const handleRunAudit = async () => {
    if (notes.trim().length < 10) {
      setError("Paste or upload your resume, DS-160 timeline, or prep notes first.");
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const report = await api.auditNotes({
        mode: modeId,
        candidate_notes: notes.trim(),
        document_name: docName,
      });
      setActiveAudit(report);
      await refreshAudits();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Audit failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteAudit(id);
      if (activeAudit?.id === id) setActiveAudit(null);
      await refreshAudits();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete audit.");
    }
  };

  const severityBadge = (sev: "high" | "medium" | "low") => {
    if (sev === "high") return "badge-danger";
    if (sev === "medium") return "badge-warn";
    return "badge-accent";
  };

  return (
    <div className="stack">
      {!geminiConfigured && (
        <div className="alert alert-warn" style={{ marginBottom: 0 }}>
          Add your free Gemini API key in <code>backend/.env</code> to run an AI Red-Flag Audit.
        </div>
      )}

      <div className="card stack">
        <div className="row-between">
          <div>
            <div className="row-gap" style={{ marginBottom: 4 }}>
              <ShieldAlert size={18} color="#dc2626" />
              <h2 className="section-title" style={{ margin: 0 }}>
                DS-160 / Resume Red-Flag & Timeline Audit
              </h2>
              <span className="badge badge-accent">1 Gemini call · Saved locally</span>
            </div>
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Spot timeline overlaps, prior-refusal traps, missing bracketed details, and the 5
              toughest cross-questions an officer or hiring manager will ask — strictly from your
              real notes.
            </p>
          </div>
        </div>

        <div className="row-gap">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`nav-tab ${m.id === modeId ? "active" : ""}`}
              onClick={() => setModeId(m.id)}
            >
              {m.short_label}
            </button>
          ))}
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: 0 }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="row-between">
          <div className="row-gap" style={{ gap: 6 }}>
            {profiles.length > 0 && (
              <>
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
                      setModeId(p.mode || "f1_visa");
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </>
            )}
          </div>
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
              <Upload size={14} /> {uploading ? "Extracting..." : docName ? docName : "Upload PDF/TXT"}
            </button>
          </div>
        </div>

        <textarea
          className="textarea"
          rows={7}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Paste your DS-160 timeline, F-1 prep notes, or resume here..."
        />

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleRunAudit}
          disabled={running || notes.trim().length < 10}
        >
          <ShieldAlert size={16} />
          {running ? "Scanning for Red Flags & Timeline Traps (1 Gemini call)..." : "Run Red-Flag & Timeline Audit"}
        </button>
      </div>

      {activeAudit && (
        <div className="stack">
          <div className="card">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <h3 className="section-title" style={{ margin: 0 }}>
                Audit Summary
              </h3>
              <span className="badge badge-success">
                <ShieldCheck size={12} /> Grounded in your notes only
              </span>
            </div>
            <p style={{ margin: 0, fontSize: "0.93rem" }}>{activeAudit.summary}</p>
          </div>

          {/* Red Flags */}
          <div className="card stack">
            <h3 className="section-title" style={{ margin: 0 }}>
              Red Flags & Vulnerable Points ({activeAudit.red_flags.length})
            </h3>
            {activeAudit.red_flags.length === 0 ? (
              <div className="alert alert-success" style={{ marginBottom: 0 }}>
                <CheckCircle2 size={16} />
                <span>No major red flags detected in your notes.</span>
              </div>
            ) : (
              activeAudit.red_flags.map((rf, i) => (
                <div key={i} className="card-muted stack" style={{ gap: 6 }}>
                  <div className="row-between">
                    <strong style={{ fontSize: "0.92rem" }}>{rf.issue}</strong>
                    <span className={`badge ${severityBadge(rf.severity)}`}>
                      {rf.severity.toUpperCase()} RISK
                    </span>
                  </div>
                  <div className="subtle">
                    <strong>From your notes:</strong> {rf.evidence_in_notes}
                  </div>
                  <div className="rewrite-box" style={{ padding: "8px 12px" }}>
                    <strong>Honest 1-sentence strategy:</strong> {rf.honest_one_sentence_fix}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Timeline & Missing Details */}
          <div className="grid-2">
            <div className="card stack">
              <h3 className="section-title row-gap" style={{ margin: 0 }}>
                <Calendar size={17} color="#2563eb" /> Extracted Timeline Check
              </h3>
              {activeAudit.timeline.length === 0 ? (
                <p className="subtle">No explicit dates found in your notes.</p>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {activeAudit.timeline.map((t, i) => (
                    <div key={i} className="card-muted">
                      <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
                        {t.period} — {t.event}
                      </div>
                      <div className="subtle" style={{ marginTop: 2 }}>
                        {t.consistency_note}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card stack">
              <h3 className="section-title" style={{ margin: 0 }}>
                Top 5 Cross-Questions You Will Likely Get
              </h3>
              <div className="stack" style={{ gap: 8 }}>
                {activeAudit.top_5_cross_questions.map((q, i) => (
                  <div key={i} className="card-muted row-between" style={{ gap: 8 }}>
                    <span style={{ fontSize: "0.87rem", flex: 1 }}>
                      {i + 1}. “{q}”
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onCoachQuestion({ mode: activeAudit.mode, question: q, notes })}
                    >
                      <Sparkles size={13} /> Coach <ArrowRight size={12} />
                    </button>
                  </div>
                ))}
              </div>

              {activeAudit.missing_placeholders.length > 0 && (
                <div>
                  <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: 6 }}>
                    Unfilled / Missing Details to Settle Before Interview:
                  </div>
                  <div className="chip-row">
                    {activeAudit.missing_placeholders.map((m, i) => (
                      <span key={i} className="badge badge-warn">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {savedAudits.length > 0 && (
        <div className="card stack">
          <h3 className="section-title" style={{ margin: 0 }}>
            Saved Audits ({savedAudits.length})
          </h3>
          {savedAudits.map((a) => (
            <div key={a.id} className="card-muted row-between">
              <div style={{ cursor: "pointer", flex: 1 }} onClick={() => setActiveAudit(a)}>
                <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                  {a.document_name || a.mode} · {a.red_flags.length} flag(s)
                </div>
                <div className="subtle">
                  {new Date(a.created_at).toLocaleString()} — {a.summary.slice(0, 110)}…
                </div>
              </div>
              <div className="row-gap">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveAudit(a)}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => handleDelete(a.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
