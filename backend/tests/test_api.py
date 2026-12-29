import asyncio
import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import Database
from app.gemini_service import GeminiInterviewService
from app.main import app
from app import main as main_module
from app.models import BodyLanguageSummary
from app.speech_metrics import analyze_answer_metrics


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    test_db = Database(tmp_path / "test_interview_coach.db")
    test_db.init_db()
    monkeypatch.setattr(main_module, "db", test_db)
    return TestClient(app)


def test_health_and_modes(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert "practice-only" in data["practice_only_notice"].lower()

    modes_res = client.get("/api/modes")
    assert modes_res.status_code == 200
    modes = modes_res.json()
    mode_ids = [m["id"] for m in modes]
    assert mode_ids == ["f1_visa", "software_engineer", "data_annotation", "hr"]

    f1 = modes[0]
    assert f1["strict_brisk"] is True
    assert f1["target_duration_seconds"] == 120
    assert f1["max_answer_seconds"] == 18
    assert f1["max_answer_words"] == 45
    assert len(f1["categories"]) >= 5


def test_upload_txt_document(client: TestClient):
    notes = b"2025: B.Tech CSE, CGPA 8.16. Dec 2025 to Aug 2026: AI/LLM Analyst at Innodata."
    res = client.post(
        "/api/documents/upload",
        files={"file": ("notes.txt", notes, "text/plain")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["filename"] == "notes.txt"
    assert "Innodata" in body["extracted_text"]
    assert body["truncated"] is False


def test_speech_metrics_fillers_pauses_and_wpm():
    answer = "Um, basically I finished my B.Tech in 2025... and, like, you know, I worked at Innodata."
    metrics = analyze_answer_metrics(answer=answer, duration_sec=10.0, client_long_pauses=2)
    assert metrics["word_count"] >= 14
    assert metrics["filler_count"] >= 4
    assert metrics["filler_words"]["um"] == 1
    assert metrics["filler_words"]["basically"] == 1
    assert metrics["filler_words"]["like"] == 1
    assert metrics["filler_words"]["you know"] == 1
    # 2 client pauses + 1 "..." text pause = 3
    assert metrics["long_pause_count"] == 3
    assert metrics["wpm"] is not None and metrics["wpm"] > 50


def test_full_text_interview_flow_and_api_call_budget(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    call_counter = {"questions": 0, "reports": 0}

    async def fake_next_question(bank, candidate_notes, turns, next_turn_index, max_questions, strictness="realistic"):
        call_counter["questions"] += 1
        if next_turn_index == 1:
            return {
                "question": "Why were you refused on 16 January 2026, and what changed since then?",
                "topic": "Prior Refusal",
                "is_follow_up": False,
            }, None
        return {
            "question": "You said Innodata started in February 2026 — your notes say December 2025. Which is accurate?",
            "topic": "Timeline Follow-up",
            "is_follow_up": True,
        }, None

    async def fake_final_report(bank, candidate_notes, turns, speech_summary, body_language):
        call_counter["reports"] += 1
        from app.models import ContradictionItem, PerAnswerFeedback, SessionReport

        return (
            SessionReport(
                overall_clarity=7.5,
                overall_relevance=8.0,
                overall_consistency=5.5,
                summary="Clear career goal, but one timeline mismatch with your uploaded notes needs fixing.",
                per_answer=[
                    PerAnswerFeedback(
                        turn_index=t.turn_index,
                        question=t.question,
                        answer=t.answer or "",
                        clarity=7.5,
                        relevance=8.0,
                        consistency=5.5,
                        brief_note="Keep dates aligned with your DS-160 and notes.",
                        shorter_natural_version="I worked at Innodata from December 2025 to August 2026.",
                    )
                    for t in turns
                    if t.answer
                ],
                contradictions=[
                    ContradictionItem(
                        turn_index=1,
                        claim_in_answer="Started Innodata in February 2026",
                        source_conflict="Notes: Dec 2025 to Aug 2026: AI/LLM Analyst at Innodata",
                        explanation="Answer stated February 2026, contradicting December 2025 in your notes.",
                    )
                ],
                top_3_fixes=[
                    "Align Innodata start date to December 2025 everywhere.",
                    "Cut filler words like 'um' and 'basically'.",
                    "Keep each F-1 Visa answer to 2-4 concise sentences.",
                ],
                speech_summary=speech_summary,
                body_language=body_language,
            ),
            None,
        )

    monkeypatch.setattr(main_module.gemini_service, "generate_next_question", fake_next_question)
    monkeypatch.setattr(main_module.gemini_service, "generate_final_report", fake_final_report)

    # 1. Start session (1 API call for Q1)
    start_res = client.post(
        "/api/sessions",
        json={
            "mode": "f1_visa",
            "candidate_notes": "Dec 2025 to Aug 2026: AI/LLM Analyst at Innodata.",
            "document_name": "f1_prep.txt",
            "interaction_mode": "text",
            "max_questions": 4,
        },
    )
    assert start_res.status_code == 200
    session = start_res.json()
    session_id = session["id"]
    assert session["api_calls_used"] == 1
    assert len(session["turns"]) == 1

    # 2. Answer Q1 (1 API call for Q2 follow-up)
    ans1 = client.post(
        f"/api/sessions/{session_id}/answer",
        json={
            "answer": "Um, I was refused in January 2026 and basically started Innodata in February 2026.",
            "answer_duration_sec": 12.0,
            "long_pause_count": 1,
            "interrupted": False,
            "finish_after": False,
        },
    )
    assert ans1.status_code == 200
    ans1_data = ans1.json()
    assert ans1_data["api_calls_used"] == 2
    assert ans1_data["next_turn"]["turn_index"] == 2
    assert ans1_data["next_turn"]["is_follow_up"] is True
    assert ans1_data["answered_turn"]["filler_count"] == 2

    # 3. Answer Q2 with finish_after=True (0 extra question calls!)
    ans2 = client.post(
        f"/api/sessions/{session_id}/answer",
        json={
            "answer": "Sorry, December 2025 is right — before the refusal.",
            "answer_duration_sec": 6.0,
            "long_pause_count": 0,
            "interrupted": False,
            "finish_after": True,
        },
    )
    assert ans2.status_code == 200
    ans2_data = ans2.json()
    assert ans2_data["next_turn"] is None
    assert ans2_data["is_complete"] is True
    assert ans2_data["api_calls_used"] == 2

    # 4. Finish & generate final report with optional body language summary (1 API call)
    body_lang = BodyLanguageSummary(
        samples_count=120,
        eye_contact_pct=78.5,
        head_movement_score=0.14,
        head_movement_label="Steady",
        posture_upright_pct=86.0,
        posture_label="Mostly upright",
        hand_fidget_events=2,
        hand_fidget_label="Calm",
    )
    finish_res = client.post(
        f"/api/sessions/{session_id}/finish",
        json={"body_language": body_lang.model_dump()},
    )
    assert finish_res.status_code == 200
    finished = finish_res.json()
    assert finished["status"] == "completed"
    assert finished["api_calls_used"] == 3  # 2 questions + 1 final report!
    assert call_counter == {"questions": 2, "reports": 1}
    assert len(finished["report"]["contradictions"]) == 1
    assert len(finished["report"]["top_3_fixes"]) == 3
    assert finished["report"]["body_language"]["eye_contact_pct"] == 78.5

    # 5. Progress & history saved in SQLite
    prog = client.get("/api/progress").json()
    assert prog["total_sessions"] == 1
    assert prog["completed_sessions"] == 1
    assert prog["averages"]["clarity"] == 7.5
    assert prog["history"][0]["total_filler_words"] == 2


def test_gemini_rate_limit_retry_backoff(monkeypatch: pytest.MonkeyPatch):
    """Verify 429 rate-limit response waits and retries automatically."""
    service = GeminiInterviewService()
    monkeypatch.setattr(settings, "gemini_api_key", "test-key-123")
    monkeypatch.setattr(settings, "gemini_max_retries", 2)
    monkeypatch.setattr(settings, "gemini_base_retry_seconds", 0.01)

    attempts = {"count": 0}
    slept: list[float] = []

    async def fake_sleep(seconds: float):
        slept.append(seconds)

    async def fake_post(self, url, headers=None, json=None):
        attempts["count"] += 1
        if attempts["count"] == 1:
            return httpx.Response(
                429,
                headers={"Retry-After": "1"},
                json={"error": {"message": "Quota exceeded"}},
            )
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '{"question": "Why did you choose Illinois Tech?", "topic": "University", "is_follow_up": false}'
                                }
                            ]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr("app.gemini_service.asyncio.sleep", fake_sleep)
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    parsed, notice = asyncio.run(service._call_gemini_json("sys", "user"))
    assert attempts["count"] == 2
    assert len(slept) == 1
    assert parsed["question"] == "Why did you choose Illinois Tech?"
    assert notice is not None and "rate limit" in notice.lower()


def test_question_bank_put_and_pdf_error_handling(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    # Redirect QUESTION_BANKS_DIR to a temp copy so we never dirty real JSON files during test
    import shutil
    from app import question_bank as qb_module

    temp_banks = tmp_path / "question_banks"
    shutil.copytree(qb_module.QUESTION_BANKS_DIR, temp_banks)
    monkeypatch.setattr(qb_module, "QUESTION_BANKS_DIR", temp_banks)

    put_res = client.put(
        "/api/modes/hr",
        json={
            "categories": [
                {"name": "Custom", "questions": ["What excites you about this role?"]}
            ]
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["categories"][0]["questions"] == ["What excites you about this role?"]

    # Reject unsupported file extension cleanly
    bad_file = client.post(
        "/api/documents/upload",
        files={"file": ("malware.exe", b"binary", "application/octet-stream")},
    )
    assert bad_file.status_code == 400
    assert "Unsupported file type" in bad_file.json()["detail"]


def test_voice_webcam_session_interruption_and_body_language_persistence(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    async def fake_q(bank, candidate_notes, turns, next_turn_index, max_questions, strictness="realistic"):
        return {"question": "Why Illinois Tech?", "topic": "University", "is_follow_up": False}, None

    async def fake_report(bank, candidate_notes, turns, speech_summary, body_language):
        from app.models import PerAnswerFeedback, SessionReport

        return (
            SessionReport(
                overall_clarity=8.0,
                overall_relevance=8.5,
                overall_consistency=9.0,
                summary="Concise and consistent.",
                per_answer=[
                    PerAnswerFeedback(
                        turn_index=1,
                        question="Why Illinois Tech?",
                        answer=turns[0].answer or "",
                        clarity=8.0,
                        relevance=8.5,
                        consistency=9.0,
                        brief_note="Keep pace steady.",
                        shorter_natural_version="Illinois Tech's MS in AI fits my Innodata model evaluation background.",
                    )
                ],
                contradictions=[],
                top_3_fixes=[
                    "Keep answers under 30 seconds.",
                    "Maintain eye contact with the camera lens.",
                    "Avoid starting answers with 'um'.",
                ],
                speech_summary=speech_summary,
                body_language=body_language,
            ),
            None,
        )

    monkeypatch.setattr(main_module.gemini_service, "generate_next_question", fake_q)
    monkeypatch.setattr(main_module.gemini_service, "generate_final_report", fake_report)

    s = client.post(
        "/api/sessions",
        json={
            "mode": "f1_visa",
            "candidate_notes": "MS in AI at Illinois Tech. Innodata AI/LLM Analyst.",
            "interaction_mode": "voice_webcam",
            "max_questions": 2,
        },
    ).json()

    body = BodyLanguageSummary(
        samples_count=90,
        eye_contact_pct=82.0,
        head_movement_score=0.06,
        head_movement_label="Steady",
        posture_upright_pct=88.0,
        posture_label="Mostly upright",
        hand_fidget_events=1,
        hand_fidget_label="Calm",
    )

    ans = client.post(
        f"/api/sessions/{s['id']}/answer",
        json={
            "answer": "Um, Illinois Tech's MS in AI directly builds on my model evaluation work at Innodata.",
            "answer_duration_sec": 31.0,
            "long_pause_count": 2,
            "interrupted": True,
            "finish_after": True,
            "body_language": body.model_dump(),
        },
    )
    assert ans.status_code == 200
    assert ans.json()["answered_turn"]["interrupted"] is True
    assert ans.json()["answered_turn"]["long_pause_count"] == 2

    fin = client.post(f"/api/sessions/{s['id']}/finish", json={})
    assert fin.status_code == 200
    rep = fin.json()["report"]
    assert rep["speech_summary"]["interrupted_answers"] == 1
    assert rep["speech_summary"]["total_long_pauses"] == 2
    assert rep["body_language"]["posture_label"] == "Mostly upright"
    assert "Video never leaves your device" in rep["body_language"]["disclaimer"]


def _make_minimal_pdf(text: str) -> bytes:
    """Build a valid 1-page PDF containing selectable text without extra dependencies."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        f"5 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("latin-1")
        + stream
        + b"\nendstream\nendobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "latin-1"
        )
    )
    return bytes(out)


def test_upload_real_pdf_document(client: TestClient):
    pdf_bytes = _make_minimal_pdf("Resume: B.Tech CSE 2025 CGPA 8.16 Innodata LLM Analyst")
    res = client.post(
        "/api/documents/upload",
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["filename"] == "resume.pdf"
    assert "Innodata" in body["extracted_text"]
    assert "8.16" in body["extracted_text"]


def test_visa_expert_coach_suggest_list_and_delete(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    from app.models import VisaCoachCard

    async def fake_coach(bank, question, candidate_notes, rough_answer):
        return (
            VisaCoachCard(
                id="coach1234567",
                mode=bank.id,
                question=question,
                rough_answer=rough_answer,
                what_officer_actually_checks="Checks whether your reason for leaving India is genuine and specific.",
                human_answer="I finished my B.Tech in 2025 and worked at Innodata evaluating AI models. Seeing where models fail made me want formal graduate training in AI.",
                key_talking_points=[
                    "State your B.Tech and Innodata work directly.",
                    "Connect model evaluation to why you need deeper AI training.",
                    "Keep it to 2-3 calm sentences.",
                ],
                robotic_phrases_to_avoid=[
                    "Avoid 'prestigious institution' or 'best education system in the world'."
                ],
                likely_follow_up="Why not study AI in India instead?",
                cross_questions=[
                    "Why not study AI in India instead?",
                    "Why this university and not a cheaper one?",
                    "What exact role will you return to?",
                ],
                delivery_tip="Pause one second before answering and speak steadily.",
                created_at="2026-12-29T00:00:00+00:00",
            ),
            None,
        )

    monkeypatch.setattr(main_module.gemini_service, "generate_visa_coach_card", fake_coach)

    res = client.post(
        "/api/coach/suggest",
        json={
            "mode": "f1_visa",
            "question": "Why do you want to study AI in the US?",
            "candidate_notes": "2025 B.Tech CSE. Dec 2025-Aug 2026 AI/LLM Analyst at Innodata.",
            "rough_answer": "i worked on ai models at innodata and want deeper training",
        },
    )
    assert res.status_code == 200
    card = res.json()
    assert card["id"] == "coach1234567"
    assert "Innodata" in card["human_answer"]
    assert len(card["key_talking_points"]) == 3
    assert len(card["cross_questions"]) == 3

    listed = client.get("/api/coach/cards")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == "coach1234567"

    deleted = client.delete("/api/coach/cards/coach1234567")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert client.get("/api/coach/cards").json() == []


def test_candidate_profile_vault_crud(client: TestClient):
    create = client.post(
        "/api/profiles",
        json={
            "name": "My F-1 Visa Notes",
            "mode": "f1_visa",
            "document_name": "f1_prep.pdf",
            "notes": "2025 B.Tech CSE CGPA 8.16. Innodata Dec 2025-Aug 2026.",
        },
    )
    assert create.status_code == 200
    prof = create.json()
    assert prof["name"] == "My F-1 Visa Notes"

    listed = client.get("/api/profiles").json()
    assert len(listed) == 1
    assert listed[0]["id"] == prof["id"]

    deleted = client.delete(f"/api/profiles/{prof['id']}")
    assert deleted.status_code == 200
    assert client.get("/api/profiles").json() == []


def test_notes_red_flag_audit_crud(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from app.models import NotesAuditReport, RedFlagItem, TimelineEntry

    async def fake_audit(bank, candidate_notes, document_name=None):
        return (
            NotesAuditReport(
                id="audit1234567",
                mode=bank.id,
                document_name=document_name,
                summary="Timeline is clear, but dual M.Tech + MS enrollment and prior refusal need crisp 1-sentence answers.",
                red_flags=[
                    RedFlagItem(
                        severity="high",
                        issue="Enrolled in M.Tech while applying for US MS",
                        evidence_in_notes="Mar 2026 onward: M.Tech at Lords",
                        honest_one_sentence_fix="State clearly whether you will finish or discontinue M.Tech and why the US MS gives different training.",
                    )
                ],
                timeline=[
                    TimelineEntry(
                        period="Dec 2025 – Aug 2026",
                        event="AI/LLM Analyst at Innodata",
                        consistency_note="Started before the Jan 2026 refusal — never say it started after.",
                    )
                ],
                missing_placeholders=["[sponsor annual income]", "[exact course 1 & 2]"],
                top_5_cross_questions=[
                    "You are already doing an M.Tech — why an MS too?",
                    "Why were you refused on 16 January 2026?",
                    "What changed since your refusal?",
                    "Why not finish AI study in India?",
                    "How will your sponsor fund the full I-20 amount?",
                ],
                created_at="2026-12-29T00:00:00+00:00",
            ),
            None,
        )

    monkeypatch.setattr(main_module.gemini_service, "audit_candidate_notes", fake_audit)

    res = client.post(
        "/api/audit/notes",
        json={
            "mode": "f1_visa",
            "candidate_notes": "2025 B.Tech CSE. Dec 2025-Aug 2026 Innodata. Mar 2026 M.Tech at Lords.",
            "document_name": "f1_notes.txt",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["id"] == "audit1234567"
    assert body["red_flags"][0]["severity"] == "high"
    assert len(body["top_5_cross_questions"]) == 5

    hist = client.get("/api/audit/history").json()
    assert len(hist) == 1

    d = client.delete("/api/audit/audit1234567")
    assert d.status_code == 200
    assert client.get("/api/audit/history").json() == []


def test_sqlite_backup_export_and_import(client: TestClient):
    client.post(
        "/api/profiles",
        json={"name": "F-1 Backup Profile", "mode": "f1_visa", "notes": "B.Tech 2025 Innodata"},
    )
    exported = client.get("/api/backup/export")
    assert exported.status_code == 200
    backup = exported.json()
    assert backup["app"] == "InterviewCoach"
    assert len(backup["profiles"]) == 1

    # Delete profile, then restore from backup JSON
    pid = backup["profiles"][0]["id"]
    client.delete(f"/api/profiles/{pid}")
    assert client.get("/api/profiles").json() == []

    restored = client.post("/api/backup/import", json=backup)
    assert restored.status_code == 200
    assert restored.json()["imported"]["profiles"] == 1
    assert len(client.get("/api/profiles").json()) == 1







