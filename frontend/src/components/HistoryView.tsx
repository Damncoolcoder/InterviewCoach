import { useMemo, useRef, useState } from "react";
import { Calendar, CheckCircle2, Download, Flame, Trash2, TrendingUp, Upload } from "lucide-react";
import { api } from "../api/client";
import type { ProgressResponse } from "../types";

interface HistoryViewProps {
  progress: ProgressResponse | null;
  loading: boolean;
  targetDate: string;
  onTargetDateChange: (val: string) => void;
  onOpenSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onDataRestored?: () => Promise<void>;
}

function computePracticeStreak(datesIso: string[]): number {
  if (datesIso.length === 0) return 0;
  const uniqueDays = Array.from(
    new Set(
      datesIso.map((d) => {
        const dt = new Date(d);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
          dt.getDate()
        ).padStart(2, "0")}`;
      })
    )
  )
    .sort()
    .reverse();

  let streak = 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = 0; i < uniqueDays.length; i++) {
    const [y, m, day] = uniqueDays[i].split("-").map(Number);
    const cur = new Date(y, m - 1, day);
    const diffDays = Math.round((today.getTime() - cur.getTime()) / 86400000);
    if (i === 0 && diffDays > 1) return 0;
    if (i === 0) {
      streak = 1;
    } else {
      const [py, pm, pday] = uniqueDays[i - 1].split("-").map(Number);
      const prev = new Date(py, pm - 1, pday);
      const gap = Math.round((prev.getTime() - cur.getTime()) / 86400000);
      if (gap === 1) streak += 1;
      else break;
    }
  }
  return streak;
}

export function HistoryView({
  progress,
  loading,
  targetDate,
  onTargetDateChange,
  onOpenSession,
  onDeleteSession,
  onDataRestored,
}: HistoryViewProps) {
  const [modeFilter, setModeFilter] = useState<string>("all");
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExportBackup = async () => {
    setBackupError(null);
    setBackupNotice(null);
    try {
      const data = await api.exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `interview-coach-backup-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupNotice("Exported full local SQLite backup (profiles, playbook, audits & history).");
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Could not export backup.");
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.importBackup(parsed);
      const imp = res.imported || {};
      setBackupNotice(
        `Restored backup: ${imp.profiles ?? 0} profile(s), ${imp.coach_cards ?? 0} playbook card(s), ${imp.audits ?? 0} audit(s), ${imp.sessions ?? 0} session(s).`
      );
      if (onDataRestored) await onDataRestored();
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Invalid backup JSON file.");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  const filteredHistory = useMemo(() => {
    if (!progress) return [];
    if (modeFilter === "all") return progress.history;
    return progress.history.filter((h) => h.mode === modeFilter);
  }, [progress, modeFilter]);

  const streakDays = useMemo(
    () => computePracticeStreak((progress?.history || []).map((h) => h.created_at)),
    [progress]
  );

  const daysUntilInterview = useMemo(() => {
    if (!targetDate) return null;
    const target = new Date(targetDate + "T00:00:00");
    if (Number.isNaN(target.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil((target.getTime() - today.getTime()) / 86400000);
  }, [targetDate]);

  if (loading) {
    return <div className="card muted">Loading saved sessions from SQLite...</div>;
  }

  const completedOrdered = [...filteredHistory]
    .filter((h) => h.status === "completed" && h.overall_clarity != null)
    .reverse()
    .slice(-12);

  return (
    <div className="stack">
      {/* Interview Countdown & Practice Streak */}
      <div className="card row-between">
        <div className="row-gap">
          <Calendar size={18} color="#2563eb" />
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.94rem" }}>
              Target Interview Date & Practice Streak
            </div>
            <div className="subtle">
              {daysUntilInterview !== null
                ? daysUntilInterview >= 0
                  ? `${daysUntilInterview} day(s) left until your interview (${targetDate})`
                  : `Target date (${targetDate}) passed`
                : "Set your interview date (e.g. 2027-01-29) to track your countdown."}
            </div>
          </div>
        </div>
        <div className="row-gap">
          <span className="badge badge-warn" style={{ padding: "5px 10px" }}>
            <Flame size={14} /> Streak: {streakDays} day{streakDays === 1 ? "" : "s"}
          </span>
          <input
            type="date"
            className="input"
            style={{ width: 165, padding: "6px 10px" }}
            value={targetDate}
            onChange={(e) => onTargetDateChange(e.target.value)}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportBackup}>
            <Download size={14} /> Backup JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            onChange={handleImportBackup}
            style={{ display: "none" }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={14} /> Restore
          </button>
        </div>
      </div>

      {backupNotice && (
        <div className="alert alert-success" style={{ marginBottom: 0 }}>
          <CheckCircle2 size={16} />
          <span>{backupNotice}</span>
        </div>
      )}
      {backupError && (
        <div className="alert alert-danger" style={{ marginBottom: 0 }}>
          <span>{backupError}</span>
        </div>
      )}

      {!progress || progress.history.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 36 }}>
          <h3 className="section-title">No Practice Sessions Yet</h3>
          <p className="section-sub" style={{ marginBottom: 0 }}>
            Complete a mock interview to save scores, filler-word trends, and reports locally in
            SQLite.
          </p>
        </div>
      ) : (
        <>
          <div className="grid-4">
            <div className="card">
              <div className="subtle">Completed Sessions</div>
              <div className="score-value">{progress.completed_sessions}</div>
              <div className="subtle">{progress.total_sessions} total saved</div>
            </div>
            <div className="card">
              <div className="subtle">Avg Clarity</div>
              <div className="score-value" style={{ color: "#2563eb" }}>
                {progress.averages.clarity != null ? `${progress.averages.clarity}/10` : "—"}
              </div>
            </div>
            <div className="card">
              <div className="subtle">Avg Relevance</div>
              <div className="score-value" style={{ color: "#059669" }}>
                {progress.averages.relevance != null ? `${progress.averages.relevance}/10` : "—"}
              </div>
            </div>
            <div className="card">
              <div className="subtle">Avg Consistency</div>
              <div className="score-value" style={{ color: "#7c3aed" }}>
                {progress.averages.consistency != null
                  ? `${progress.averages.consistency}/10`
                  : "—"}
              </div>
              <div className="subtle">
                Avg fillers:{" "}
                {progress.averages.filler_words != null ? progress.averages.filler_words : "—"}
              </div>
            </div>
          </div>

          {completedOrdered.length > 0 && (
            <div className="card">
              <div className="row-between" style={{ marginBottom: 14 }}>
                <h3 className="section-title row-gap" style={{ margin: 0 }}>
                  <TrendingUp size={18} color="#2563eb" /> Score Progress (Recent Completed
                  Sessions)
                </h3>
                <div className="row-gap subtle">
                  <span>Blue: Clarity</span>
                  <span>·</span>
                  <span>Green: Relevance</span>
                  <span>·</span>
                  <span>Purple: Consistency</span>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${completedOrdered.length}, minmax(44px, 1fr))`,
                  gap: 10,
                  alignItems: "end",
                  height: 150,
                  paddingTop: 10,
                }}
              >
                {completedOrdered.map((s, idx) => (
                  <div
                    key={s.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      height: "100%",
                      justifyContent: "flex-end",
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-end",
                        gap: 3,
                        height: 110,
                      }}
                    >
                      <div
                        title={`Clarity: ${s.overall_clarity}/10`}
                        style={{
                          width: 10,
                          height: `${(s.overall_clarity ?? 0) * 10}%`,
                          background: "#2563eb",
                          borderRadius: "4px 4px 0 0",
                        }}
                      />
                      <div
                        title={`Relevance: ${s.overall_relevance}/10`}
                        style={{
                          width: 10,
                          height: `${(s.overall_relevance ?? 0) * 10}%`,
                          background: "#059669",
                          borderRadius: "4px 4px 0 0",
                        }}
                      />
                      <div
                        title={`Consistency: ${s.overall_consistency}/10`}
                        style={{
                          width: 10,
                          height: `${(s.overall_consistency ?? 0) * 10}%`,
                          background: "#7c3aed",
                          borderRadius: "4px 4px 0 0",
                        }}
                      />
                    </div>
                    <span className="subtle" style={{ fontSize: "0.72rem" }}>
                      #{idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card" style={{ overflowX: "auto" }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h3 className="section-title" style={{ margin: 0 }}>
                Saved Sessions ({filteredHistory.length})
              </h3>
              <select
                className="select"
                style={{ width: 190, padding: "6px 10px" }}
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
              >
                <option value="all">All Interview Modes</option>
                <option value="f1_visa">F-1 Visa Officer</option>
                <option value="software_engineer">Software Engineer</option>
                <option value="data_annotation">AI Data Annotation</option>
                <option value="hr">HR & Behavioral</option>
              </select>
            </div>
            <table className="history-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Mode</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Scores (C / R / Con)</th>
                  <th>Fillers / Pauses</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.map((item) => (
                  <tr key={item.id}>
                    <td>{new Date(item.created_at).toLocaleString()}</td>
                    <td>
                      <strong>{item.mode_name}</strong>
                      {item.document_name && <div className="subtle">{item.document_name}</div>}
                    </td>
                    <td>{item.interaction_mode.replace("_", " + ")}</td>
                    <td>
                      <span
                        className={`badge ${
                          item.status === "completed" ? "badge-success" : "badge-warn"
                        }`}
                      >
                        {item.status === "completed" ? "Completed" : "In Progress"}
                      </span>
                    </td>
                    <td>
                      {item.overall_clarity != null
                        ? `${item.overall_clarity} / ${item.overall_relevance} / ${item.overall_consistency}`
                        : `${item.answered_count} answered`}
                    </td>
                    <td>
                      {item.total_filler_words} / {item.total_long_pauses}
                    </td>
                    <td>
                      <div className="row-gap">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onOpenSession(item.id)}
                        >
                          {item.status === "completed" ? "View Report" : "Resume"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          title="Delete session"
                          onClick={() => onDeleteSession(item.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
