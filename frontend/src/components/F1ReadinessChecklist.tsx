import { useEffect, useState } from "react";
import { CheckSquare, ChevronDown, ChevronUp, ClipboardCheck } from "lucide-react";

const STORAGE_KEY = "interview_coach_f1_checklist_v1";

const CHECKLIST_ITEMS = [
  {
    id: "i20_term",
    label: "I-20 shows your current program start date (not an old deferred term).",
  },
  {
    id: "sevis_link",
    label: "SEVIS fee payment is confirmed linked to the SEVIS ID on your current I-20.",
  },
  {
    id: "ds160_match",
    label: "DS-160 matches every spoken date: prior refusal, exact job dates, and current enrollment.",
  },
  {
    id: "social_public",
    label: "Social media profiles checked and set to public per F-1 guidance.",
  },
  {
    id: "refusal_slip",
    label: "Reviewed your prior refusal slip (e.g. 214(b)) and settled your real 1-sentence update.",
  },
  {
    id: "uni_facts",
    label: "Know university city/address, 2 exact courses, credits, and I-20 yearly cost cold.",
  },
  {
    id: "sponsor_facts",
    label: "Know sponsor's exact occupation, annual income, dependents, savings, and loan bank.",
  },
  {
    id: "return_plan",
    label: "Settled a genuine 1–2 sentence post-graduation return plan (role + real companies + ties).",
  },
];

export function F1ReadinessChecklist() {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checked));
    } catch {
      // Ignore storage quota errors
    }
  }, [checked]);

  const doneCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;
  const pct = Math.round((doneCount / CHECKLIST_ITEMS.length) * 100);

  return (
    <div className="card">
      <div
        className="row-between"
        style={{ cursor: "pointer" }}
        onClick={() => setOpen((o) => !o)}
      >
        <div className="row-gap">
          <ClipboardCheck size={18} color="#2563eb" />
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.94rem" }}>
              F-1 Pre-Interview Document & Consistency Checklist
            </div>
            <div className="subtle">
              Saved locally in your browser · {doneCount}/{CHECKLIST_ITEMS.length} ready ({pct}%)
            </div>
          </div>
        </div>
        <div className="row-gap">
          <span className={`badge ${pct === 100 ? "badge-success" : "badge-accent"}`}>
            {pct === 100 ? "All Checked" : `${pct}% Ready`}
          </span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {open && (
        <div className="stack" style={{ gap: 8, marginTop: 14 }}>
          {CHECKLIST_ITEMS.map((item) => {
            const isDone = Boolean(checked[item.id]);
            return (
              <label
                key={item.id}
                className="card-muted row-gap"
                style={{
                  cursor: "pointer",
                  padding: "9px 12px",
                  flexWrap: "nowrap",
                  alignItems: "flex-start",
                  opacity: isDone ? 0.78 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={isDone}
                  onChange={() =>
                    setChecked((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                  }
                  style={{ marginTop: 3 }}
                />
                <span
                  style={{
                    fontSize: "0.86rem",
                    textDecoration: isDone ? "line-through" : "none",
                  }}
                >
                  {item.label}
                </span>
                {isDone && <CheckSquare size={14} color="#059669" style={{ marginLeft: "auto", flexShrink: 0 }} />}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
