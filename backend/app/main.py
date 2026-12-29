from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .db import db
from .gemini_service import (
    GeminiConfigError,
    GeminiRateLimitError,
    GeminiServiceError,
    gemini_service,
)
from .models import (
    AuditNotesRequest,
    CandidateProfile,
    CreateProfileRequest,
    CreateSessionRequest,
    DocumentUploadResponse,
    FinishSessionRequest,
    HealthResponse,
    NotesAuditReport,
    ProgressResponse,
    QuestionBank,
    SessionListItem,
    SessionResponse,
    SubmitAnswerRequest,
    SubmitAnswerResponse,
    UpdateQuestionBankRequest,
    VisaCoachCard,
    VisaCoachRequest,
)
from .pdf_parser import DocumentParseError, extract_text_from_upload
from .question_bank import list_question_banks, load_question_bank, update_question_bank
from .speech_metrics import analyze_answer_metrics, summarize_session_speech


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


app = FastAPI(
    title="InterviewCoach API",
    description="Practice-only mock interview studio backend (FastAPI + SQLite + Gemini Flash-Lite).",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _handle_gemini_error(exc: Exception) -> HTTPException:
    if isinstance(exc, GeminiConfigError):
        return HTTPException(status_code=503, detail=str(exc))
    if isinstance(exc, GeminiRateLimitError):
        return HTTPException(status_code=429, detail=str(exc))
    if isinstance(exc, GeminiServiceError):
        return HTTPException(status_code=502, detail=str(exc))
    return HTTPException(status_code=500, detail=f"Unexpected error: {exc}")


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        gemini_configured=settings.is_gemini_configured,
        gemini_model=settings.gemini_model,
    )


@app.get("/api/modes", response_model=list[QuestionBank])
async def get_modes() -> list[QuestionBank]:
    return list_question_banks()


@app.get("/api/modes/{mode_id}", response_model=QuestionBank)
async def get_mode(mode_id: str) -> QuestionBank:
    try:
        return load_question_bank(mode_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.put("/api/modes/{mode_id}", response_model=QuestionBank)
async def put_mode(mode_id: str, payload: UpdateQuestionBankRequest) -> QuestionBank:
    try:
        return update_question_bank(mode_id, payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid question bank update: {exc}") from exc


@app.post("/api/documents/upload", response_model=DocumentUploadResponse)
async def upload_document(file: UploadFile = File(...)) -> DocumentUploadResponse:
    raw = await file.read()
    try:
        extracted, truncated = extract_text_from_upload(file.filename or "notes.txt", raw)
    except DocumentParseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return DocumentUploadResponse(
        filename=file.filename or "notes.txt",
        char_count=len(extracted),
        extracted_text=extracted,
        truncated=truncated,
    )


@app.post("/api/sessions", response_model=SessionResponse)
async def create_session(payload: CreateSessionRequest) -> SessionResponse:
    try:
        bank = load_question_bank(payload.mode)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    max_q = payload.max_questions or bank.recommended_questions

    # Strictly 1 Gemini API call to generate the opening question
    try:
        first_q, retry_notice = await gemini_service.generate_next_question(
            bank=bank,
            candidate_notes=payload.candidate_notes,
            turns=[],
            next_turn_index=1,
            max_questions=max_q,
            strictness=payload.strictness,
        )
    except Exception as exc:
        raise _handle_gemini_error(exc) from exc

    session_id = db.create_session(
        mode=bank.id,
        interaction_mode=payload.interaction_mode,
        candidate_notes=payload.candidate_notes,
        document_name=payload.document_name,
        max_questions=max_q,
        strictness=payload.strictness,
    )
    db.increment_api_calls(session_id, 1)
    db.add_turn(
        session_id=session_id,
        turn_index=1,
        question=first_q["question"],
        topic=first_q.get("topic"),
        is_follow_up=False,
    )

    session = db.get_session(session_id)
    assert session is not None
    session.retry_notice = retry_notice
    return session


@app.get("/api/sessions", response_model=list[SessionListItem])
async def list_sessions(limit: int = 50) -> list[SessionListItem]:
    return db.list_sessions(limit=max(1, min(limit, 200)))


@app.get("/api/progress", response_model=ProgressResponse)
async def get_progress() -> ProgressResponse:
    return db.get_progress()


@app.get("/api/sessions/{session_id}", response_model=SessionResponse)
async def get_session(session_id: str) -> SessionResponse:
    session = db.get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    return session


@app.delete("/api/sessions/{session_id}")
async def delete_session(session_id: str) -> dict:
    deleted = db.delete_session(session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"deleted": True, "id": session_id}


@app.post("/api/sessions/{session_id}/answer", response_model=SubmitAnswerResponse)
async def submit_answer(session_id: str, payload: SubmitAnswerRequest) -> SubmitAnswerResponse:
    session = db.get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session.status == "completed":
        raise HTTPException(status_code=400, detail="Session is already completed.")
    if not session.turns:
        raise HTTPException(status_code=400, detail="Session has no active question.")

    answer_text = payload.answer.strip()
    if not answer_text:
        raise HTTPException(status_code=400, detail="Answer cannot be empty.")

    current_turn = session.turns[-1]
    if current_turn.answer is not None:
        raise HTTPException(status_code=400, detail="Current question is already answered.")

    metrics = analyze_answer_metrics(
        answer=answer_text,
        duration_sec=payload.answer_duration_sec,
        client_long_pauses=payload.long_pause_count,
    )
    answered_turn = db.save_answer(
        session_id=session_id,
        turn_index=current_turn.turn_index,
        answer=answer_text,
        answer_duration_sec=payload.answer_duration_sec,
        metrics=metrics,
        interrupted=payload.interrupted,
    )

    if payload.body_language is not None:
        db.save_body_language(session_id, payload.body_language)

    # Save API calls: if user wants to finish now OR we reached max_questions, do NOT generate another question.
    should_stop = payload.finish_after or (current_turn.turn_index >= session.max_questions)
    if should_stop:
        updated = db.get_session(session_id)
        return SubmitAnswerResponse(
            session_id=session_id,
            answered_turn=answered_turn,
            next_turn=None,
            is_complete=True,
            api_calls_used=updated.api_calls_used if updated else session.api_calls_used,
            retry_notice=None,
        )

    bank = load_question_bank(session.mode)
    updated_session = db.get_session(session_id)
    assert updated_session is not None
    next_index = current_turn.turn_index + 1

    # Strictly 1 Gemini API call for the follow-up / next question
    try:
        next_q, retry_notice = await gemini_service.generate_next_question(
            bank=bank,
            candidate_notes=updated_session.candidate_notes,
            turns=updated_session.turns,
            next_turn_index=next_index,
            max_questions=updated_session.max_questions,
            strictness=updated_session.strictness,
        )
    except Exception as exc:
        raise _handle_gemini_error(exc) from exc

    api_calls = db.increment_api_calls(session_id, 1)
    next_turn = db.add_turn(
        session_id=session_id,
        turn_index=next_index,
        question=next_q["question"],
        topic=next_q.get("topic"),
        is_follow_up=bool(next_q.get("is_follow_up", False)),
    )

    return SubmitAnswerResponse(
        session_id=session_id,
        answered_turn=answered_turn,
        next_turn=next_turn,
        is_complete=False,
        api_calls_used=api_calls,
        retry_notice=retry_notice,
    )


@app.post("/api/sessions/{session_id}/finish", response_model=SessionResponse)
async def finish_session(
    session_id: str, payload: Optional[FinishSessionRequest] = None
) -> SessionResponse:
    session = db.get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session.status == "completed" and session.report is not None:
        return session

    answered_turns = [t for t in session.turns if t.answer and t.answer.strip()]
    if not answered_turns:
        raise HTTPException(
            status_code=400,
            detail="Answer at least one question before generating the session report.",
        )

    body_lang = (
        payload.body_language
        if payload and payload.body_language is not None
        else session.body_language
    )
    speech_summary = summarize_session_speech(session.turns)
    bank = load_question_bank(session.mode)

    # Strictly 1 Gemini API call for the entire final report
    try:
        report, retry_notice = await gemini_service.generate_final_report(
            bank=bank,
            candidate_notes=session.candidate_notes,
            turns=session.turns,
            speech_summary=speech_summary,
            body_language=body_lang,
        )
    except Exception as exc:
        raise _handle_gemini_error(exc) from exc

    db.increment_api_calls(session_id, 1)
    db.complete_session(session_id=session_id, report=report, body_language=body_lang)

    final_session = db.get_session(session_id)
    assert final_session is not None
    final_session.retry_notice = retry_notice
    return final_session


@app.post("/api/coach/suggest", response_model=VisaCoachCard)
async def suggest_human_answer(payload: VisaCoachRequest) -> VisaCoachCard:
    """1 Gemini API call: Visa / Interview Expert Coach showing how to answer naturally like a human."""
    try:
        bank = load_question_bank(payload.mode)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    try:
        card, _notice = await gemini_service.generate_visa_coach_card(
            bank=bank,
            question=payload.question,
            candidate_notes=payload.candidate_notes,
            rough_answer=payload.rough_answer,
        )
    except Exception as exc:
        raise _handle_gemini_error(exc) from exc

    db.save_coach_card(card)
    return card


@app.get("/api/coach/cards", response_model=list[VisaCoachCard])
async def list_coach_cards(limit: int = 50) -> list[VisaCoachCard]:
    return db.list_coach_cards(limit=max(1, min(limit, 200)))


@app.delete("/api/coach/cards/{card_id}")
async def delete_coach_card(card_id: str) -> dict:
    deleted = db.delete_coach_card(card_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Coach card not found.")
    return {"deleted": True, "id": card_id}


@app.get("/api/profiles", response_model=list[CandidateProfile])
async def list_profiles(limit: int = 50) -> list[CandidateProfile]:
    return db.list_profiles(limit=max(1, min(limit, 100)))


@app.post("/api/profiles", response_model=CandidateProfile)
async def create_profile(payload: CreateProfileRequest) -> CandidateProfile:
    return db.save_profile(
        name=payload.name,
        mode=payload.mode,
        notes=payload.notes,
        document_name=payload.document_name,
    )


@app.delete("/api/profiles/{profile_id}")
async def delete_profile(profile_id: str) -> dict:
    deleted = db.delete_profile(profile_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return {"deleted": True, "id": profile_id}


@app.post("/api/audit/notes", response_model=NotesAuditReport)
async def audit_notes(payload: AuditNotesRequest) -> NotesAuditReport:
    """1 Gemini API call: Audit resume/DS-160 notes for red flags, timeline overlaps, and top 5 cross-questions."""
    try:
        bank = load_question_bank(payload.mode)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    try:
        report, _notice = await gemini_service.audit_candidate_notes(
            bank=bank,
            candidate_notes=payload.candidate_notes,
            document_name=payload.document_name,
        )
    except Exception as exc:
        raise _handle_gemini_error(exc) from exc

    db.save_audit(report)
    return report


@app.get("/api/audit/history", response_model=list[NotesAuditReport])
async def list_audits(limit: int = 30) -> list[NotesAuditReport]:
    return db.list_audits(limit=max(1, min(limit, 100)))


@app.delete("/api/audit/{audit_id}")
async def delete_audit(audit_id: str) -> dict:
    deleted = db.delete_audit(audit_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Audit report not found.")
    return {"deleted": True, "id": audit_id}


@app.get("/api/backup/export")
async def export_backup() -> dict:
    return db.export_backup()


@app.post("/api/backup/import")
async def import_backup(payload: dict) -> dict:
    if not isinstance(payload, dict) or payload.get("app") != "InterviewCoach":
        raise HTTPException(
            status_code=400,
            detail="Invalid backup file. Please upload a JSON file exported by InterviewCoach.",
        )
    imported = db.import_backup(payload)
    return {"status": "ok", "imported": imported}


# Serve built React frontend in single-container production deployments (Render / Hugging Face Spaces / Docker)
FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")
    mediapipe_dir = FRONTEND_DIST / "mediapipe"
    if mediapipe_dir.exists():
        app.mount("/mediapipe", StaticFiles(directory=str(mediapipe_dir)), name="mediapipe")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))





