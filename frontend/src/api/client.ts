import type {
  BodyLanguageSummary,
  CandidateProfile,
  DocumentUploadResponse,
  HealthResponse,
  InteractionMode,
  NotesAuditReport,
  ProgressResponse,
  QuestionBank,
  QuestionCategory,
  SessionResponse,
  StrictnessLevel,
  SubmitAnswerResponse,
  VisaCoachCard,
} from "../types";

const API_BASE = "/api";

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        message = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      const txt = await res.text();
      if (txt) message = txt.slice(0, 240);
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => apiRequest<HealthResponse>("/health"),

  listModes: () => apiRequest<QuestionBank[]>("/modes"),

  updateModeQuestions: (
    modeId: string,
    payload: { categories: QuestionCategory[]; tips?: string[]; research_topics?: string[] }
  ) =>
    apiRequest<QuestionBank>(`/modes/${encodeURIComponent(modeId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  uploadDocument: async (file: File): Promise<DocumentUploadResponse> => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest<DocumentUploadResponse>("/documents/upload", {
      method: "POST",
      body: form,
    });
  },

  createSession: (payload: {
    mode: string;
    candidate_notes: string;
    document_name?: string | null;
    interaction_mode: InteractionMode;
    strictness?: StrictnessLevel;
    max_questions?: number;
  }) =>
    apiRequest<SessionResponse>("/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  getSession: (sessionId: string) =>
    apiRequest<SessionResponse>(`/sessions/${encodeURIComponent(sessionId)}`),

  deleteSession: (sessionId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),

  submitAnswer: (
    sessionId: string,
    payload: {
      answer: string;
      answer_duration_sec?: number;
      long_pause_count?: number;
      interrupted?: boolean;
      finish_after?: boolean;
      body_language?: BodyLanguageSummary | null;
    }
  ) =>
    apiRequest<SubmitAnswerResponse>(`/sessions/${encodeURIComponent(sessionId)}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  finishSession: (sessionId: string, body_language?: BodyLanguageSummary | null) =>
    apiRequest<SessionResponse>(`/sessions/${encodeURIComponent(sessionId)}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body_language: body_language ?? null }),
    }),

  getProgress: () => apiRequest<ProgressResponse>("/progress"),

  suggestHumanAnswer: (payload: {
    question: string;
    candidate_notes: string;
    rough_answer: string;
    mode: string;
  }) =>
    apiRequest<VisaCoachCard>("/coach/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listCoachCards: () => apiRequest<VisaCoachCard[]>("/coach/cards"),

  deleteCoachCard: (cardId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/coach/cards/${encodeURIComponent(cardId)}`, {
      method: "DELETE",
    }),

  listProfiles: () => apiRequest<CandidateProfile[]>("/profiles"),

  saveProfile: (payload: {
    name: string;
    mode: string;
    notes: string;
    document_name?: string | null;
  }) =>
    apiRequest<CandidateProfile>("/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteProfile: (profileId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/profiles/${encodeURIComponent(profileId)}`, {
      method: "DELETE",
    }),

  auditNotes: (payload: {
    mode: string;
    candidate_notes: string;
    document_name?: string | null;
  }) =>
    apiRequest<NotesAuditReport>("/audit/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listAudits: () => apiRequest<NotesAuditReport[]>("/audit/history"),

  deleteAudit: (auditId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/audit/${encodeURIComponent(auditId)}`, {
      method: "DELETE",
    }),

  exportBackup: () => apiRequest<Record<string, unknown>>("/backup/export"),

  importBackup: (payload: Record<string, unknown>) =>
    apiRequest<{ status: string; imported: Record<string, number> }>("/backup/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};
