import { useState } from "react";
import { CheckCircle2, Plus, Save, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { QuestionBank, QuestionCategory } from "../types";

interface QuestionBankEditorProps {
  modes: QuestionBank[];
  onUpdated: (updated: QuestionBank) => void;
}

export function QuestionBankEditor({ modes, onUpdated }: QuestionBankEditorProps) {
  const [selectedId, setSelectedId] = useState(modes[0]?.id || "f1_visa");
  const current = modes.find((m) => m.id === selectedId) || modes[0];
  const [categories, setCategories] = useState<QuestionCategory[]>(current?.categories || []);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleSwitch = (mode: QuestionBank) => {
    setSelectedId(mode.id);
    setCategories(mode.categories.map((c) => ({ ...c, questions: [...c.questions] })));
    setSavedMsg(null);
    setErrMsg(null);
  };

  const handleQuestionChange = (catIdx: number, qIdx: number, value: string) => {
    setCategories((prev) =>
      prev.map((c, ci) =>
        ci === catIdx
          ? { ...c, questions: c.questions.map((q, qi) => (qi === qIdx ? value : q)) }
          : c
      )
    );
  };

  const handleAddQuestion = (catIdx: number) => {
    setCategories((prev) =>
      prev.map((c, ci) => (ci === catIdx ? { ...c, questions: [...c.questions, ""] } : c))
    );
  };

  const handleDeleteQuestion = (catIdx: number, qIdx: number) => {
    setCategories((prev) =>
      prev.map((c, ci) =>
        ci === catIdx ? { ...c, questions: c.questions.filter((_, qi) => qi !== qIdx) } : c
      )
    );
  };

  const handleAddCategory = () => {
    setCategories((prev) => [...prev, { name: "New Category", questions: [""] }]);
  };

  const handleCategoryNameChange = (catIdx: number, value: string) => {
    setCategories((prev) =>
      prev.map((c, ci) => (ci === catIdx ? { ...c, name: value } : c))
    );
  };

  const handleSave = async () => {
    if (!current) return;
    setSaving(true);
    setSavedMsg(null);
    setErrMsg(null);
    try {
      const cleaned = categories
        .map((c) => ({
          name: c.name.trim() || "General",
          questions: c.questions.map((q) => q.trim()).filter(Boolean),
        }))
        .filter((c) => c.questions.length > 0);
      const updated = await api.updateModeQuestions(current.id, { categories: cleaned });
      onUpdated(updated);
      setCategories(updated.categories);
      setSavedMsg(`Saved to backend/question_banks/${current.id}.json`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to save question bank.");
    } finally {
      setSaving(false);
    }
  };

  if (!current) return null;

  return (
    <div className="stack">
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title">Editable Question Banks (JSON)</h2>
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Edit questions here or directly in <code>backend/question_banks/{current.id}.json</code>.
            </p>
          </div>
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleAddCategory}
            >
              <Plus size={14} /> Add Category
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
              <Save size={14} />
              {saving ? "Saving..." : "Save JSON Bank"}
            </button>
          </div>
        </div>

        <div className="row-gap">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`nav-tab ${m.id === current.id ? "active" : ""}`}
              onClick={() => handleSwitch(m)}
            >
              {m.short_label}
            </button>
          ))}
        </div>

        {savedMsg && (
          <div className="alert alert-success" style={{ marginTop: 12, marginBottom: 0 }}>
            <CheckCircle2 size={16} />
            <span>{savedMsg}</span>
          </div>
        )}
        {errMsg && (
          <div className="alert alert-danger" style={{ marginTop: 12, marginBottom: 0 }}>
            {errMsg}
          </div>
        )}
      </div>

      {categories.map((cat, catIdx) => (
        <div key={`${current.id}-${catIdx}`} className="card stack" style={{ gap: 10 }}>
          <div className="row-between">
            <input
              className="input"
              style={{ maxWidth: 320, fontWeight: 700 }}
              value={cat.name}
              onChange={(e) => handleCategoryNameChange(catIdx, e.target.value)}
              placeholder="Category name..."
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleAddQuestion(catIdx)}
            >
              <Plus size={14} /> Add Question
            </button>
          </div>
          {cat.questions.map((q, qIdx) => (
            <div key={qIdx} className="row-gap" style={{ flexWrap: "nowrap" }}>
              <input
                className="input"
                value={q}
                onChange={(e) => handleQuestionChange(catIdx, qIdx, e.target.value)}
                placeholder="Enter interview question..."
              />
              <button
                type="button"
                className="btn btn-danger btn-sm"
                title="Remove question"
                onClick={() => handleDeleteQuestion(catIdx, qIdx)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
