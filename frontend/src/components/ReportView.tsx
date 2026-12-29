import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  MessageCircle,
  Printer,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { SessionResponse } from "../types";

interface ReportViewProps {
  session: SessionResponse;
  onStartNew: () => void;
  onBackToHistory?: () => void;
  onCoachAnswer?: (params: {
    mode: string;
    question: string;
    roughAnswer: string;
    notes: string;
  }) => void;
}

function scoreColor(score: number): string {
  if (score >= 8) return "#059669";
  if (score >= 6) return "#2563eb";
  if (score >= 4.5) return "#d97706";
  return "#dc2626";
}

export function ReportView({
  session,
  onStartNew,
  onBackToHistory,
  onCoachAnswer,
}: ReportViewProps) {
  const [copiedTurn, setCopiedTurn] = useState<number | null>(null);
  const report = session.report;
  if (!report) {
    return (
      <div className="card">
        <p className="muted">No report found for this session.</p>
        <button type="button" className="btn btn-primary" onClick={onStartNew}>
          Start New Practice Session
        </button>
      </div>
    );
  }

  const speech = report.speech_summary;
  const bodyLang = report.body_language || session.body_language;
  const fillerEntries = Object.entries(speech.filler_breakdown || {});

  const handleDownloadMarkdown = () => {
    const lines = [
      `# InterviewCoach Report — ${session.mode_name}`,
      `- Date: ${new Date(session.created_at).toLocaleString()}`,
      `- Interaction: ${session.interaction_mode}`,
      `- Overall Clarity: ${report.overall_clarity}/10`,
      `- Overall Relevance: ${report.overall_relevance}/10`,
      `- Overall Consistency: ${report.overall_consistency}/10`,
      "",
      `## Summary`,
      report.summary,
      "",
      `## Top 3 Fixes Next`,
      ...report.top_3_fixes.map((f, i) => `${i + 1}. ${f}`),
      "",
      `## Speech Metrics`,
      `- Avg words/answer: ${speech.avg_words_per_answer}`,
      `- Speaking pace: ${speech.avg_wpm ? `${speech.avg_wpm} WPM` : "Text mode"}`,
      `- Filler words: ${speech.total_filler_words}`,
      `- Long pauses (>=2s): ${speech.total_long_pauses}`,
      "",
      `## Contradictions`,
      ...(report.contradictions.length === 0
        ? ["- None detected."]
        : report.contradictions.map(
            (c) => `- **Turn ${c.turn_index ?? "?"}**: Said "${c.claim_in_answer}" vs ${c.source_conflict} — ${c.explanation}`
          )),
      "",
      `## Per-Answer Feedback`,
      ...report.per_answer.flatMap((a) => [
        `### Q${a.turn_index}: ${a.question}`,
        `- Scores: Clarity ${a.clarity}/10 · Relevance ${a.relevance}/10 · Consistency ${a.consistency}/10`,
        `- Your answer: ${a.answer}`,
        `- Coach note: ${a.brief_note}`,
        `- Shorter natural version: "${a.shorter_natural_version}"`,
        "",
      ]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `interview-coach-${session.mode}-${session.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyRewrite = async (turnIndex: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTurn(turnIndex);
      setTimeout(() => setCopiedTurn(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="stack">
      <div className="card">
        <div className="row-between">
          <div>
            <div className="row-gap" style={{ marginBottom: 6 }}>
              <span className="badge badge-accent">{session.mode_name}</span>
              <span className="badge">Mode: {session.interaction_mode.replace("_", " + ")}</span>
              <span className="badge">API calls: {session.api_calls_used}</span>
              <span className="badge badge-success">Completed</span>
            </div>
            <h2 className="section-title" style={{ fontSize: "1.28rem", marginBottom: 4 }}>
              Session Evaluation Report
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.92rem" }}>
              {report.summary}
            </p>
          </div>
          <div className="row-gap no-print">
            {onBackToHistory && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onBackToHistory}>
                <ArrowLeft size={14} /> History
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleDownloadMarkdown}
            >
              <Download size={14} /> Export .md
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => window.print()}
            >
              <Printer size={14} /> Print / PDF
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onStartNew}>
              Practice Again
            </button>
          </div>
        </div>
      </div>

      {session.retry_notice && (
        <div className="alert alert-info" style={{ marginBottom: 0 }}>
          <Sparkles size={16} />
          <span>{session.retry_notice}</span>
        </div>
      )}

      {/* Overall Scores */}
      <div className="grid-3">
        {[
          { label: "Clarity", value: report.overall_clarity },
          { label: "Relevance", value: report.overall_relevance },
          { label: "Consistency", value: report.overall_consistency },
        ].map((item) => (
          <div key={item.label} className="card">
            <div className="row-between">
              <span style={{ fontWeight: 600, color: "#374151" }}>{item.label}</span>
              <span className="score-value" style={{ color: scoreColor(item.value) }}>
                {item.value.toFixed(1)}
                <span style={{ fontSize: "0.9rem", color: "#6b7280", fontWeight: 500 }}>/10</span>
              </span>
            </div>
            <div className="score-bar-track">
              <div
                className="score-bar-fill"
                style={{
                  width: `${Math.min(100, item.value * 10)}%`,
                  background: scoreColor(item.value),
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Top 3 Fixes + Contradictions */}
      <div className="grid-2">
        <div className="card">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            3 Things to Fix Next
          </h3>
          <div className="stack" style={{ gap: 10 }}>
            {report.top_3_fixes.map((fix, idx) => (
              <div key={idx} className="fix-item">
                <span className="fix-num">{idx + 1}</span>
                <span style={{ fontSize: "0.9rem" }}>{fix}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            Contradiction & Fact Check
          </h3>
          {report.contradictions.length === 0 ? (
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              <CheckCircle2 size={18} />
              <div>
                <strong>No contradictions flagged.</strong> Your answers stayed consistent with each
                other and with your uploaded resume/notes.
              </div>
            </div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {report.contradictions.map((c, idx) => (
                <div key={idx} className="contradiction-box">
                  <div className="row-gap" style={{ marginBottom: 4 }}>
                    <AlertTriangle size={15} color="#dc2626" />
                    <strong style={{ fontSize: "0.86rem", color: "#991b1b" }}>
                      {c.turn_index ? `Turn ${c.turn_index} mismatch` : "Consistency flag"}
                    </strong>
                  </div>
                  <div style={{ fontSize: "0.85rem", marginBottom: 4 }}>
                    <strong>You said:</strong> “{c.claim_in_answer}”
                  </div>
                  <div style={{ fontSize: "0.85rem", marginBottom: 4 }}>
                    <strong>Conflicts with:</strong> {c.source_conflict}
                  </div>
                  <div style={{ fontSize: "0.84rem", color: "#7f1d1d" }}>{c.explanation}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Speech & Delivery Metrics */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Speech Pace, Filler Words & Pauses
          </h3>
          <span className="subtle">Measured deterministically — zero extra API calls</span>
        </div>

        <div className="grid-4" style={{ marginBottom: fillerEntries.length ? 12 : 0 }}>
          <div className="card-muted">
            <div className="subtle">Avg Answer Length</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
              {speech.avg_words_per_answer} words
            </div>
          </div>
          <div className="card-muted">
            <div className="subtle">Speaking Pace</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
              {speech.avg_wpm ? `${speech.avg_wpm} WPM` : "Text mode"}
            </div>
          </div>
          <div className="card-muted">
            <div className="subtle">Filler Words</div>
            <div
              style={{
                fontSize: "1.25rem",
                fontWeight: 700,
                color: speech.total_filler_words > 5 ? "#d97706" : "#111827",
              }}
            >
              {speech.total_filler_words}
            </div>
          </div>
          <div className="card-muted">
            <div className="subtle">Long Pauses (≥ 2s)</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>{speech.total_long_pauses}</div>
          </div>
        </div>

        {fillerEntries.length > 0 && (
          <div className="row-gap">
            <span className="subtle">Filler breakdown:</span>
            {fillerEntries.map(([word, count]) => (
              <span key={word} className="badge badge-warn">
                “{word}” × {count}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Body Language Rough Practice Signals (Stage 3) */}
      {bodyLang && bodyLang.samples_count > 0 && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <h3 className="section-title row-gap" style={{ margin: 0 }}>
              <Camera size={18} color="#2563eb" /> Body Language — Rough Practice Signals
            </h3>
            <span className="badge badge-success">Processed 100% on your device</span>
          </div>
          <p className="section-sub">{bodyLang.disclaimer}</p>
          <div className="grid-4">
            <div className="card-muted">
              <div className="subtle">Camera Eye Contact</div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>
                {bodyLang.eye_contact_pct.toFixed(0)}%
              </div>
            </div>
            <div className="card-muted">
              <div className="subtle">Head Movement</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                {bodyLang.head_movement_label}
              </div>
            </div>
            <div className="card-muted">
              <div className="subtle">Posture Alignment</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                {bodyLang.posture_upright_pct.toFixed(0)}% ({bodyLang.posture_label})
              </div>
            </div>
            <div className="card-muted">
              <div className="subtle">Hand Fidgeting</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                {bodyLang.hand_fidget_label} ({bodyLang.hand_fidget_events})
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Answer Breakdown */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Per-Answer Feedback & Shorter Natural Versions
          </h3>
          <span className="subtle row-gap">
            <ShieldCheck size={14} color="#059669" /> Uses only facts you provided
          </span>
        </div>

        <div className="stack">
          {report.per_answer.map((item) => {
            const turn = session.turns.find((t) => t.turn_index === item.turn_index);
            return (
              <div key={item.turn_index} className="card-muted stack" style={{ gap: 10 }}>
                <div className="row-between">
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                    Q{item.turn_index}: {item.question}
                  </div>
                  <div className="row-gap">
                    <span className="badge badge-accent">Clarity {item.clarity}/10</span>
                    <span className="badge badge-accent">Relevance {item.relevance}/10</span>
                    <span className="badge badge-accent">Consistency {item.consistency}/10</span>
                  </div>
                </div>

                <div style={{ fontSize: "0.88rem", color: "#374151" }}>
                  <strong>Your answer:</strong> {item.answer}
                  {turn && (
                    <span className="subtle" style={{ marginLeft: 8 }}>
                      ({turn.word_count} words
                      {turn.wpm ? `, ${turn.wpm} WPM` : ""}
                      {turn.filler_count ? `, ${turn.filler_count} fillers` : ""}
                      {turn.long_pause_count ? `, ${turn.long_pause_count} pauses` : ""})
                    </span>
                  )}
                </div>

                <div className="row-gap" style={{ fontSize: "0.86rem", color: "#1f2937" }}>
                  <MessageCircle size={15} color="#2563eb" />
                  <span>{item.brief_note}</span>
                </div>

                <div className="rewrite-box">
                  <div className="row-between" style={{ marginBottom: 4 }}>
                    <div style={{ fontSize: "0.78rem", fontWeight: 700 }}>
                      Shorter, More Natural Version (only your facts):
                    </div>
                    <div className="row-gap no-print" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                        onClick={() => handleCopyRewrite(item.turn_index, item.shorter_natural_version)}
                      >
                        {copiedTurn === item.turn_index ? <Check size={12} /> : <Copy size={12} />}
                        {copiedTurn === item.turn_index ? "Copied" : "Copy"}
                      </button>
                      {onCoachAnswer && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                          onClick={() =>
                            onCoachAnswer({
                              mode: session.mode,
                              question: item.question,
                              roughAnswer: item.answer,
                              notes: session.candidate_notes,
                            })
                          }
                        >
                          <Sparkles size={12} /> Deep-Coach
                        </button>
                      )}
                    </div>
                  </div>
                  <div>“{item.shorter_natural_version}”</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="subtle" style={{ textAlign: "center" }}>
        {report.factuality_notice}
      </div>
    </div>
  );
}
