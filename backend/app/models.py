from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


InteractionMode = Literal["text", "voice", "voice_webcam"]
StrictnessLevel = Literal["gentle", "realistic", "strict"]


class QuestionCategory(BaseModel):
    name: str
    questions: list[str]


class QuestionBank(BaseModel):
    id: str
    name: str
    short_label: str
    description: str
    persona: str
    strict_brisk: bool = False
    target_duration_seconds: int = 600
    recommended_questions: int = 6
    max_answer_seconds: int = 90
    max_answer_words: int = 200
    interrupt_message: str = "Keep it concise — let's move to the next question."
    tips: list[str] = Field(default_factory=list)
    research_topics: list[str] = Field(default_factory=list)
    categories: list[QuestionCategory] = Field(default_factory=list)


class UpdateQuestionBankRequest(BaseModel):
    categories: list[QuestionCategory]
    tips: Optional[list[str]] = None
    research_topics: Optional[list[str]] = None


class DocumentUploadResponse(BaseModel):
    filename: str
    char_count: int
    extracted_text: str
    truncated: bool = False


class BodyLanguageSummary(BaseModel):
    samples_count: int = 0
    eye_contact_pct: float = 0.0
    head_movement_score: float = 0.0
    head_movement_label: str = "Not measured"
    posture_upright_pct: float = 0.0
    posture_label: str = "Not measured"
    hand_fidget_events: int = 0
    hand_fidget_label: str = "Not measured"
    disclaimer: str = (
        "Rough practice signals estimated locally in your browser — not a judgement of confidence. "
        "Video never leaves your device."
    )


class CreateSessionRequest(BaseModel):
    mode: str
    candidate_notes: str = ""
    document_name: Optional[str] = None
    interaction_mode: InteractionMode = "text"
    strictness: StrictnessLevel = "realistic"
    max_questions: Optional[int] = Field(default=None, ge=1, le=20)


class TurnRecord(BaseModel):
    id: Optional[int] = None
    turn_index: int
    question: str
    topic: Optional[str] = None
    is_follow_up: bool = False
    answer: Optional[str] = None
    answer_duration_sec: Optional[float] = None
    word_count: int = 0
    wpm: Optional[float] = None
    filler_count: int = 0
    filler_words: dict[str, int] = Field(default_factory=dict)
    long_pause_count: int = 0
    interrupted: bool = False
    created_at: str


class SubmitAnswerRequest(BaseModel):
    answer: str
    answer_duration_sec: Optional[float] = Field(default=None, ge=0.0)
    long_pause_count: int = Field(default=0, ge=0)
    interrupted: bool = False
    finish_after: bool = False
    body_language: Optional[BodyLanguageSummary] = None


class SubmitAnswerResponse(BaseModel):
    session_id: str
    answered_turn: TurnRecord
    next_turn: Optional[TurnRecord] = None
    is_complete: bool = False
    api_calls_used: int = 0
    retry_notice: Optional[str] = None


class FinishSessionRequest(BaseModel):
    body_language: Optional[BodyLanguageSummary] = None


class PerAnswerFeedback(BaseModel):
    turn_index: int
    question: str
    answer: str
    clarity: float = Field(ge=1.0, le=10.0)
    relevance: float = Field(ge=1.0, le=10.0)
    consistency: float = Field(ge=1.0, le=10.0)
    brief_note: str
    shorter_natural_version: str


class ContradictionItem(BaseModel):
    turn_index: Optional[int] = None
    claim_in_answer: str
    source_conflict: str
    explanation: str


class SpeechSummary(BaseModel):
    answered_questions: int = 0
    total_words: int = 0
    avg_words_per_answer: float = 0.0
    avg_wpm: Optional[float] = None
    total_filler_words: int = 0
    filler_breakdown: dict[str, int] = Field(default_factory=dict)
    total_long_pauses: int = 0
    interrupted_answers: int = 0


class SessionReport(BaseModel):
    overall_clarity: float = Field(ge=1.0, le=10.0)
    overall_relevance: float = Field(ge=1.0, le=10.0)
    overall_consistency: float = Field(ge=1.0, le=10.0)
    summary: str
    per_answer: list[PerAnswerFeedback] = Field(default_factory=list)
    contradictions: list[ContradictionItem] = Field(default_factory=list)
    top_3_fixes: list[str] = Field(default_factory=list)
    speech_summary: SpeechSummary = Field(default_factory=SpeechSummary)
    body_language: Optional[BodyLanguageSummary] = None
    factuality_notice: str = (
        "All feedback and shorter rewrites are strictly grounded in the documents and answers you provided. "
        "No facts were invented."
    )


class SessionResponse(BaseModel):
    id: str
    mode: str
    mode_name: str
    interaction_mode: InteractionMode
    strictness: StrictnessLevel = "realistic"
    status: Literal["in_progress", "completed"]
    document_name: Optional[str] = None
    candidate_notes: str = ""
    max_questions: int
    api_calls_used: int
    created_at: str
    completed_at: Optional[str] = None
    turns: list[TurnRecord] = Field(default_factory=list)
    report: Optional[SessionReport] = None
    body_language: Optional[BodyLanguageSummary] = None
    retry_notice: Optional[str] = None


class SessionListItem(BaseModel):
    id: str
    mode: str
    mode_name: str
    interaction_mode: InteractionMode
    status: Literal["in_progress", "completed"]
    document_name: Optional[str] = None
    created_at: str
    completed_at: Optional[str] = None
    answered_count: int = 0
    api_calls_used: int = 0
    overall_clarity: Optional[float] = None
    overall_relevance: Optional[float] = None
    overall_consistency: Optional[float] = None
    total_filler_words: int = 0
    total_long_pauses: int = 0


class ProgressResponse(BaseModel):
    total_sessions: int
    completed_sessions: int
    averages: dict[str, Optional[float]]
    history: list[SessionListItem]


class HealthResponse(BaseModel):
    status: str
    gemini_configured: bool
    gemini_model: str
    practice_only_notice: str = (
        "InterviewCoach is strictly a practice-only mock interview studio. "
        "No screen hiding, overlays, or live help during real interviews."
    )


class VisaCoachRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    candidate_notes: str = ""
    rough_answer: str = ""
    mode: str = "f1_visa"


class VisaCoachCard(BaseModel):
    id: str
    mode: str
    question: str
    rough_answer: str = ""
    what_officer_actually_checks: str
    human_answer: str
    key_talking_points: list[str] = Field(default_factory=list)
    robotic_phrases_to_avoid: list[str] = Field(default_factory=list)
    likely_follow_up: str
    cross_questions: list[str] = Field(default_factory=list)
    delivery_tip: str
    factuality_notice: str = (
        "Built strictly from your provided notes and rough points — no facts were invented. "
        "Learn the talking points and say them naturally in your own words."
    )
    created_at: str
    retry_notice: Optional[str] = None


class CreateProfileRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    mode: str = "f1_visa"
    document_name: Optional[str] = None
    notes: str = Field(min_length=1)


class CandidateProfile(BaseModel):
    id: str
    name: str
    mode: str
    document_name: Optional[str] = None
    notes: str
    created_at: str
    updated_at: str


class AuditNotesRequest(BaseModel):
    mode: str = "f1_visa"
    candidate_notes: str = Field(min_length=10)
    document_name: Optional[str] = None


class RedFlagItem(BaseModel):
    severity: Literal["high", "medium", "low"] = "medium"
    issue: str
    evidence_in_notes: str
    honest_one_sentence_fix: str


class TimelineEntry(BaseModel):
    period: str
    event: str
    consistency_note: str


class NotesAuditReport(BaseModel):
    id: str
    mode: str
    document_name: Optional[str] = None
    summary: str
    red_flags: list[RedFlagItem] = Field(default_factory=list)
    timeline: list[TimelineEntry] = Field(default_factory=list)
    missing_placeholders: list[str] = Field(default_factory=list)
    top_5_cross_questions: list[str] = Field(default_factory=list)
    factuality_notice: str = (
        "Audit is based strictly on the notes you provided. No personal facts were invented."
    )
    created_at: str
    retry_notice: Optional[str] = None


