export type InteractionMode = "text" | "voice" | "voice_webcam";
export type StrictnessLevel = "gentle" | "realistic" | "strict";

export interface QuestionCategory {
  name: string;
  questions: string[];
}

export interface QuestionBank {
  id: string;
  name: string;
  short_label: string;
  description: string;
  persona: string;
  strict_brisk: boolean;
  target_duration_seconds: number;
  recommended_questions: number;
  max_answer_seconds: number;
  max_answer_words: number;
  interrupt_message: string;
  tips: string[];
  research_topics: string[];
  categories: QuestionCategory[];
}

export interface HealthResponse {
  status: string;
  gemini_configured: boolean;
  gemini_model: string;
  practice_only_notice: string;
}

export interface DocumentUploadResponse {
  filename: string;
  char_count: number;
  extracted_text: string;
  truncated: boolean;
}

export interface BodyLanguageSummary {
  samples_count: number;
  eye_contact_pct: number;
  head_movement_score: number;
  head_movement_label: string;
  posture_upright_pct: number;
  posture_label: string;
  hand_fidget_events: number;
  hand_fidget_label: string;
  disclaimer: string;
}

export interface TurnRecord {
  id?: number;
  turn_index: number;
  question: string;
  topic?: string | null;
  is_follow_up: boolean;
  answer?: string | null;
  answer_duration_sec?: number | null;
  word_count: number;
  wpm?: number | null;
  filler_count: number;
  filler_words: Record<string, number>;
  long_pause_count: number;
  interrupted: boolean;
  created_at: string;
}

export interface PerAnswerFeedback {
  turn_index: number;
  question: string;
  answer: string;
  clarity: number;
  relevance: number;
  consistency: number;
  brief_note: string;
  shorter_natural_version: string;
}

export interface ContradictionItem {
  turn_index?: number | null;
  claim_in_answer: string;
  source_conflict: string;
  explanation: string;
}

export interface SpeechSummary {
  answered_questions: number;
  total_words: number;
  avg_words_per_answer: number;
  avg_wpm?: number | null;
  total_filler_words: number;
  filler_breakdown: Record<string, number>;
  total_long_pauses: number;
  interrupted_answers: number;
}

export interface SessionReport {
  overall_clarity: number;
  overall_relevance: number;
  overall_consistency: number;
  summary: string;
  per_answer: PerAnswerFeedback[];
  contradictions: ContradictionItem[];
  top_3_fixes: string[];
  speech_summary: SpeechSummary;
  body_language?: BodyLanguageSummary | null;
  factuality_notice: string;
}

export interface SessionResponse {
  id: string;
  mode: string;
  mode_name: string;
  interaction_mode: InteractionMode;
  strictness?: StrictnessLevel;
  status: "in_progress" | "completed";
  document_name?: string | null;
  candidate_notes: string;
  max_questions: number;
  api_calls_used: number;
  created_at: string;
  completed_at?: string | null;
  turns: TurnRecord[];
  report?: SessionReport | null;
  body_language?: BodyLanguageSummary | null;
  retry_notice?: string | null;
}

export interface SubmitAnswerResponse {
  session_id: string;
  answered_turn: TurnRecord;
  next_turn?: TurnRecord | null;
  is_complete: boolean;
  api_calls_used: number;
  retry_notice?: string | null;
}

export interface SessionListItem {
  id: string;
  mode: string;
  mode_name: string;
  interaction_mode: InteractionMode;
  status: "in_progress" | "completed";
  document_name?: string | null;
  created_at: string;
  completed_at?: string | null;
  answered_count: number;
  api_calls_used: number;
  overall_clarity?: number | null;
  overall_relevance?: number | null;
  overall_consistency?: number | null;
  total_filler_words: number;
  total_long_pauses: number;
}

export interface ProgressResponse {
  total_sessions: number;
  completed_sessions: number;
  averages: {
    clarity?: number | null;
    relevance?: number | null;
    consistency?: number | null;
    filler_words?: number | null;
    long_pauses?: number | null;
  };
  history: SessionListItem[];
}

export interface VisaCoachCard {
  id: string;
  mode: string;
  question: string;
  rough_answer: string;
  what_officer_actually_checks: string;
  human_answer: string;
  key_talking_points: string[];
  robotic_phrases_to_avoid: string[];
  likely_follow_up: string;
  cross_questions: string[];
  delivery_tip: string;
  factuality_notice: string;
  created_at: string;
  retry_notice?: string | null;
}

export interface CandidateProfile {
  id: string;
  name: string;
  mode: string;
  document_name?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface RedFlagItem {
  severity: "high" | "medium" | "low";
  issue: string;
  evidence_in_notes: string;
  honest_one_sentence_fix: string;
}

export interface TimelineEntry {
  period: string;
  event: string;
  consistency_note: string;
}

export interface NotesAuditReport {
  id: string;
  mode: string;
  document_name?: string | null;
  summary: string;
  red_flags: RedFlagItem[];
  timeline: TimelineEntry[];
  missing_placeholders: string[];
  top_5_cross_questions: string[];
  factuality_notice: string;
  created_at: string;
  retry_notice?: string | null;
}



