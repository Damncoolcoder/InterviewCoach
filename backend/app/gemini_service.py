import asyncio
import json
import logging
import random
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from .config import settings
from .models import (
    BodyLanguageSummary,
    ContradictionItem,
    NotesAuditReport,
    PerAnswerFeedback,
    QuestionBank,
    RedFlagItem,
    SessionReport,
    SpeechSummary,
    StrictnessLevel,
    TimelineEntry,
    TurnRecord,
    VisaCoachCard,
)

logger = logging.getLogger(__name__)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"


class GeminiConfigError(RuntimeError):
    """Raised when GEMINI_API_KEY is missing or unconfigured."""


class GeminiRateLimitError(RuntimeError):
    """Raised when Gemini API remains rate-limited after all retries."""


class GeminiServiceError(RuntimeError):
    """Raised for non-retryable Gemini API failures."""


def _parse_retry_delay_seconds(response: httpx.Response) -> Optional[float]:
    header = response.headers.get("retry-after")
    if header:
        try:
            val = float(header.strip())
            if val > 0:
                return min(val, 30.0)
        except ValueError:
            pass

    try:
        body = response.json()
        details = body.get("error", {}).get("details", [])
        for detail in details:
            delay = detail.get("retryDelay")
            if isinstance(delay, str):
                match = re.match(r"^(\d+(?:\.\d+)?)s$", delay.strip())
                if match:
                    return min(float(match.group(1)), 30.0)
    except Exception:
        pass

    return None


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
        text = text.strip()
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

    raise GeminiServiceError("Gemini returned a response that could not be parsed as JSON.")


def _clamp_score(val: Any, default: float = 6.0) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        num = default
    return round(max(1.0, min(10.0, num)), 1)


def _format_question_bank_for_prompt(bank: QuestionBank) -> str:
    lines: list[str] = []
    for cat in bank.categories:
        lines.append(f"[{cat.name}]")
        for q in cat.questions:
            lines.append(f"- {q}")
    return "\n".join(lines)


class GeminiInterviewService:
    """Calls Gemini Flash-Lite strictly once per question and once per final report,
    with automatic backoff and retry on 429 rate-limit responses."""

    async def _call_gemini_json(
        self,
        system_instruction: str,
        user_prompt: str,
        temperature: float = 0.35,
    ) -> tuple[dict[str, Any], Optional[str]]:
        if not settings.is_gemini_configured:
            raise GeminiConfigError(
                "GEMINI_API_KEY is not configured. Open interview_coach/backend/.env, "
                "paste your free Gemini API key from https://aistudio.google.com/apikey, "
                "and restart the backend."
            )

        url = f"{GEMINI_API_BASE}/{settings.gemini_model}:generateContent"
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": settings.gemini_api_key.strip(),
        }
        payload = {
            "system_instruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
            },
        }

        total_waited = 0.0
        retries_done = 0
        max_retries = settings.gemini_max_retries

        async with httpx.AsyncClient(timeout=settings.gemini_timeout_seconds) as client:
            for attempt in range(max_retries + 1):
                try:
                    response = await client.post(url, headers=headers, json=payload)
                except (httpx.TimeoutException, httpx.NetworkError) as exc:
                    if attempt < max_retries:
                        wait_s = min(
                            settings.gemini_base_retry_seconds * (2**attempt)
                            + random.uniform(0.1, 0.5),
                            20.0,
                        )
                        retries_done += 1
                        total_waited += wait_s
                        logger.warning("Gemini network error (%s). Retrying in %.1fs...", exc, wait_s)
                        await asyncio.sleep(wait_s)
                        continue
                    raise GeminiServiceError(f"Network error contacting Gemini API: {exc}") from exc

                if response.status_code == 200:
                    data = response.json()
                    candidates = data.get("candidates") or []
                    if not candidates:
                        raise GeminiServiceError("Gemini returned no candidates.")
                    parts = candidates[0].get("content", {}).get("parts") or []
                    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
                    parsed = _extract_json_object(text)
                    notice = None
                    if retries_done > 0:
                        notice = (
                            f"Gemini free-tier rate limit reached — waited {total_waited:.1f}s "
                            f"across {retries_done} retry attempt(s) and succeeded."
                        )
                    return parsed, notice

                if response.status_code in {429, 503, 500}:
                    if attempt < max_retries:
                        server_delay = _parse_retry_delay_seconds(response)
                        backoff = settings.gemini_base_retry_seconds * (2**attempt)
                        wait_s = min(
                            (server_delay if server_delay is not None else backoff)
                            + random.uniform(0.2, 0.7),
                            30.0,
                        )
                        retries_done += 1
                        total_waited += wait_s
                        logger.warning(
                            "Gemini HTTP %s (rate limit / transient). Waiting %.1fs before retry %d/%d.",
                            response.status_code,
                            wait_s,
                            attempt + 1,
                            max_retries,
                        )
                        await asyncio.sleep(wait_s)
                        continue
                    if response.status_code == 429:
                        raise GeminiRateLimitError(
                            "Gemini free-tier rate limit is still active after automatic retries. "
                            "Please wait ~30 seconds and try again."
                        )
                    raise GeminiServiceError(
                        f"Gemini API temporary failure (HTTP {response.status_code}). Please retry."
                    )

                # Non-retryable error (e.g. 400 / 401 / 403 / 404)
                detail = ""
                try:
                    detail = response.json().get("error", {}).get("message", "")
                except Exception:
                    detail = response.text[:300]
                raise GeminiServiceError(
                    f"Gemini API error (HTTP {response.status_code}): {detail or 'Request rejected.'}"
                )

        raise GeminiRateLimitError("Gemini API retries exhausted.")

    async def generate_next_question(
        self,
        bank: QuestionBank,
        candidate_notes: str,
        turns: list[TurnRecord],
        next_turn_index: int,
        max_questions: int,
        strictness: StrictnessLevel = "realistic",
    ) -> tuple[dict[str, Any], Optional[str]]:
        if strictness == "gentle":
            strict_note = (
                "INTERVIEWER STRICTNESS: GENTLE WARM-UP. Keep a calm, clear, encouraging tone "
                "while still asking focused, practical questions (1 sentence). Still do not coach or reveal answers."
            )
        elif strictness == "strict" or bank.strict_brisk:
            strict_note = (
                "INTERVIEWER STRICTNESS: STRICT RAPID CROSS-EXAMINER (1-2 MINUTE COUNTER STYLE). "
                "Ask ONE blunt, ultra-short question (under 15 words, 1 sentence max, zero pleasantries, zero coaching). "
                "Prioritize sharp 'why this? / why not X?' cross-questions directly challenging the candidate's last answer "
                "(dates, gaps, prior refusal, dual degrees, university choice, sponsor affordability, return ties, or technical proof)."
            )
        else:
            strict_note = (
                "INTERVIEWER STRICTNESS: REALISTIC STANDARD. Ask ONE clear, focused, probing question at a time. "
                "No coaching or feedback during the interview."
            )

        system_instruction = (
            f"{bank.persona}\n\n"
            f"{strict_note}\n\n"
            "STRICT FACTUALITY RULE:\n"
            "- NEVER invent, assume, or fabricate facts about the candidate.\n"
            "- Only reference facts explicitly present in the Candidate Resume/Notes or the candidate's previous answers.\n"
            "- Ask exactly ONE question.\n"
            "- Do NOT repeat a question already asked in the transcript.\n"
            "- Return ONLY valid JSON with keys: "
            '{"question": string, "topic": string, "is_follow_up": boolean}.'
        )

        transcript_lines: list[str] = []
        for t in turns:
            transcript_lines.append(f"Q{t.turn_index}: {t.question}")
            if t.answer:
                interrupt_tag = " [INTERRUPTED - TOO LONG]" if t.interrupted else ""
                transcript_lines.append(f"A{t.turn_index}{interrupt_tag}: {t.answer}")

        transcript_block = "\n".join(transcript_lines) if transcript_lines else "(No questions asked yet — ask the opening question.)"
        notes_block = candidate_notes.strip() if candidate_notes.strip() else "(No resume or notes provided.)"

        guidance = (
            "This is the opening question (Question 1). Pick a high-impact opening question tailored to the candidate's notes and the question bank."
            if not turns
            else (
                f"This is Question {next_turn_index} of {max_questions}. "
                "Decide whether to ask a sharp follow-up directly probing a claim, gap, date, or vague point from the candidate's most recent answer, "
                "OR move to an uncovered high-priority topic from the question bank. "
                "Prioritize follow-ups when an answer was vague, contradicted the notes, or skipped a key detail."
            )
        )

        user_prompt = (
            f"INTERVIEW MODE: {bank.name}\n"
            f"QUESTION BANK (editable reference):\n{_format_question_bank_for_prompt(bank)}\n\n"
            f"CANDIDATE RESUME / NOTES:\n{notes_block}\n\n"
            f"TRANSCRIPT SO FAR:\n{transcript_block}\n\n"
            f"TASK: {guidance}\n"
            "Respond strictly as JSON: {\"question\": \"...\", \"topic\": \"...\", \"is_follow_up\": true/false}"
        )

        parsed, notice = await self._call_gemini_json(
            system_instruction=system_instruction,
            user_prompt=user_prompt,
            temperature=0.45,
        )

        question = str(parsed.get("question") or "").strip()
        if not question:
            fallback_q = bank.categories[0].questions[0] if bank.categories and bank.categories[0].questions else "Tell me about your background."
            question = fallback_q

        return {
            "question": question,
            "topic": str(parsed.get("topic") or bank.short_label).strip()[:80],
            "is_follow_up": bool(parsed.get("is_follow_up", False)) if turns else False,
        }, notice

    async def generate_final_report(
        self,
        bank: QuestionBank,
        candidate_notes: str,
        turns: list[TurnRecord],
        speech_summary: SpeechSummary,
        body_language: Optional[BodyLanguageSummary] = None,
    ) -> tuple[SessionReport, Optional[str]]:
        answered_turns = [t for t in turns if t.answer and t.answer.strip()]

        system_instruction = (
            "You are InterviewCoach, an objective, practice-only mock interview evaluator.\n"
            "Evaluate the completed mock interview strictly and constructively.\n\n"
            "CRITICAL NO-HALLUCINATION RULE:\n"
            "1. NEVER invent, guess, or add ANY facts, dates, scores, courses, universities, employers, "
            "salaries, sponsors, relatives, or personal history about the candidate.\n"
            "2. Every `shorter_natural_version` MUST be an ultra-short, natural human spoken answer "
            "(For F-1 Visa: STRICTLY 1-2 short sentences, 20-40 words, ~10-15 seconds out loud because consulate officers have ~1 minute total; for other modes: crisp and conversational) "
            "using ONLY facts explicitly stated in the Candidate Resume/Notes or the candidate's own answers. Never use robotic/memorized phrases like 'prestigious university', 'esteemed institution', 'dream country', or 'cutting-edge'.\n"
            "3. If the candidate omitted a needed fact or left a bracketed placeholder like [amount], keep a placeholder like [your exact detail] instead of making something up.\n"
            "4. For `contradictions`, ONLY flag genuine mismatches between an answer and the Candidate Resume/Notes OR between two answers. Quote both sides accurately. If there are no contradictions, return an empty list [].\n"
            "5. Provide exactly 3 concrete, high-impact items in `top_3_fixes`.\n"
            "6. If body language signals are provided, remember they are ONLY rough browser estimates — never judge the candidate's character or confidence; at most mention a practical habit (e.g. looking toward the camera).\n\n"
            "Return ONLY valid JSON with this exact schema:\n"
            "{\n"
            '  "overall_clarity": number (1-10),\n'
            '  "overall_relevance": number (1-10),\n'
            '  "overall_consistency": number (1-10),\n'
            '  "summary": string (2-3 crisp sentences),\n'
            '  "per_answer": [\n'
            "    {\n"
            '      "turn_index": integer,\n'
            '      "clarity": number (1-10),\n'
            '      "relevance": number (1-10),\n'
            '      "consistency": number (1-10),\n'
            '      "brief_note": string (1-2 sentences),\n'
            '      "shorter_natural_version": string (ONLY using candidate-provided facts)\n'
            "    }\n"
            "  ],\n"
            '  "contradictions": [\n'
            "    {\n"
            '      "turn_index": integer,\n'
            '      "claim_in_answer": string,\n'
            '      "source_conflict": string,\n'
            '      "explanation": string\n'
            "    }\n"
            "  ],\n"
            '  "top_3_fixes": [string, string, string]\n'
            "}"
        )

        qa_blocks: list[str] = []
        for t in answered_turns:
            meta = [f"words={t.word_count}", f"fillers={t.filler_count}", f"long_pauses={t.long_pause_count}"]
            if t.wpm is not None:
                meta.append(f"wpm={t.wpm}")
            if t.interrupted:
                meta.append("interrupted_for_length=true")
            qa_blocks.append(
                f"Turn {t.turn_index} ({', '.join(meta)}):\n"
                f"Question: {t.question}\n"
                f"Candidate Answer: {t.answer}"
            )

        body_lang_block = (
            json.dumps(body_language.model_dump(), indent=2)
            if body_language and body_language.samples_count > 0
            else "Not enabled in this session."
        )

        user_prompt = (
            f"INTERVIEW MODE: {bank.name} (strict_brisk={bank.strict_brisk})\n\n"
            f"CANDIDATE RESUME / NOTES (ground truth):\n{candidate_notes.strip() or '(None provided)'}\n\n"
            f"COMPLETE Q&A TRANSCRIPT:\n" + ("\n\n".join(qa_blocks) if qa_blocks else "(No answers submitted)") + "\n\n"
            f"MEASURED SPEECH METRICS:\n{json.dumps(speech_summary.model_dump(), indent=2)}\n\n"
            f"ROUGH WEBCAM PRACTICE SIGNALS (local-only, not a confidence judgement):\n{body_lang_block}\n\n"
            "Generate the complete JSON evaluation report now."
        )

        parsed, notice = await self._call_gemini_json(
            system_instruction=system_instruction,
            user_prompt=user_prompt,
            temperature=0.25,
        )

        # Normalize per-answer items so every answered turn is cleanly represented
        raw_per_answer = parsed.get("per_answer") if isinstance(parsed.get("per_answer"), list) else []
        by_idx: dict[int, dict[str, Any]] = {}
        for item in raw_per_answer:
            if isinstance(item, dict) and item.get("turn_index") is not None:
                try:
                    by_idx[int(item["turn_index"])] = item
                except (TypeError, ValueError):
                    pass

        per_answer_models: list[PerAnswerFeedback] = []
        for t in answered_turns:
            item = by_idx.get(t.turn_index, {})
            per_answer_models.append(
                PerAnswerFeedback(
                    turn_index=t.turn_index,
                    question=t.question,
                    answer=t.answer or "",
                    clarity=_clamp_score(item.get("clarity"), 6.5),
                    relevance=_clamp_score(item.get("relevance"), 6.5),
                    consistency=_clamp_score(item.get("consistency"), 7.0),
                    brief_note=str(item.get("brief_note") or "Answer recorded.").strip(),
                    shorter_natural_version=str(
                        item.get("shorter_natural_version") or (t.answer or "")
                    ).strip(),
                )
            )

        raw_contradictions = parsed.get("contradictions") if isinstance(parsed.get("contradictions"), list) else []
        contradictions: list[ContradictionItem] = []
        for c in raw_contradictions:
            if isinstance(c, dict) and c.get("claim_in_answer") and c.get("explanation"):
                t_idx = None
                if c.get("turn_index") is not None:
                    try:
                        t_idx = int(c["turn_index"])
                    except (TypeError, ValueError):
                        t_idx = None
                contradictions.append(
                    ContradictionItem(
                        turn_index=t_idx,
                        claim_in_answer=str(c.get("claim_in_answer")).strip(),
                        source_conflict=str(c.get("source_conflict") or "Uploaded notes / prior answer").strip(),
                        explanation=str(c.get("explanation")).strip(),
                    )
                )

        raw_fixes = parsed.get("top_3_fixes") if isinstance(parsed.get("top_3_fixes"), list) else []
        fixes = [str(f).strip() for f in raw_fixes if str(f).strip()][:3]
        while len(fixes) < 3:
            defaults = [
                "Trim answers to 2-4 focused sentences directly addressing what was asked.",
                "Pause for one full second before speaking to reduce filler words and mid-sentence stalls.",
                "Verify every date, role, and number spoken matches your uploaded resume and notes.",
            ]
            fixes.append(defaults[len(fixes)])

        report = SessionReport(
            overall_clarity=_clamp_score(parsed.get("overall_clarity"), 6.5),
            overall_relevance=_clamp_score(parsed.get("overall_relevance"), 6.5),
            overall_consistency=_clamp_score(parsed.get("overall_consistency"), 7.0),
            summary=str(parsed.get("summary") or "Practice session completed.").strip(),
            per_answer=per_answer_models,
            contradictions=contradictions,
            top_3_fixes=fixes,
            speech_summary=speech_summary,
            body_language=body_language,
        )
        return report, notice

    async def generate_visa_coach_card(
        self,
        bank: QuestionBank,
        question: str,
        candidate_notes: str,
        rough_answer: str,
    ) -> tuple[VisaCoachCard, Optional[str]]:
        """1 Gemini call: Expert Visa Interview Coach showing how to answer naturally like a real human."""
        is_visa = bank.id == "f1_visa"
        role_desc = (
            "You are a seasoned, honest F-1 US Student Visa Interview Coach who has helped thousands of applicants sound calm, credible, and genuinely human at the consulate counter window."
            if is_visa
            else f"You are an experienced {bank.name} interview coach who teaches candidates how to answer clearly and naturally like a real human — never robotic or scripted."
        )

        length_rule = (
            "- CONSULATE 1-MINUTE REALITY: Officers barely have 60-120 seconds total. Keep `human_answer` ULTRA-SHORT: STRICTLY 1-2 plain spoken sentences (20-40 words max, ~10-15 seconds out loud). Answer the question in the very first clause and STOP. Never give background essays.\n"
            "- CROSS-QUESTIONING: Provide 3 blunt 'why this? / why not X?' cross-questions in `cross_questions` that an officer will immediately fire after hearing that answer.\n"
            if is_visa
            else "- Keep `human_answer` crisp and conversational (2-3 plain spoken sentences, ~35-65 words). Provide 2-3 likely follow-up cross-questions in `cross_questions`.\n"
        )

        system_instruction = (
            f"{role_desc}\n\n"
            "CORE COACHING PHILOSOPHY (SHORT & HUMAN, NOT ROBOTIC):\n"
            "- Officers immediately spot long memorized coaching-center speeches. Teach the candidate to speak in plain, calm, everyday spoken English.\n"
            f"{length_rule}"
            "- Use natural contractions ('I'm', 'It's', 'I worked') — never stiff words like 'prestigious', 'esteemed', 'cutting-edge', 'hone my skills', 'dream destination', or 'myriad'.\n"
            "- Give `key_talking_points` (2-3 ultra-short memory bullets) so the candidate learns the logic instead of memorizing word-for-word.\n\n"
            "STRICT NO-HALLUCINATION RULE:\n"
            "- NEVER invent any fact, date, university course, professor name, salary, sponsor income, loan bank, company, or family detail not explicitly present in the Candidate Notes or Rough Draft.\n"
            "- If a real detail is missing (for example, sponsor income or exact course names), put a clear bracketed placeholder like [your sponsor's occupation] or [course 1] so the candidate fills in their own true fact.\n\n"
            "Return ONLY valid JSON with this exact schema:\n"
            "{\n"
            '  "what_officer_actually_checks": string (1 crisp sentence),\n'
            '  "human_answer": string (ULTRA-SHORT natural spoken answer: 1-2 sentences / 20-40 words for F-1 Visa, using ONLY real facts + [brackets] for missing details),\n'
            '  "key_talking_points": [string, string, string],\n'
            '  "robotic_phrases_to_avoid": [string, string],\n'
            '  "likely_follow_up": string (the #1 sharpest cross-question to expect immediately),\n'
            '  "cross_questions": [string, string, string] (3 sharp "why this? / why not...?" rapid cross-questions),\n'
            '  "delivery_tip": string (1 practical sentence on tone, 1-second pause, or stopping cleanly)\n'
            "}"
        )

        user_prompt = (
            f"INTERVIEW MODE: {bank.name}\n"
            f"INTERVIEW QUESTION:\n{question.strip()}\n\n"
            f"CANDIDATE RESUME / NOTES (ground truth — do not invent beyond this):\n"
            f"{candidate_notes.strip() or '(None provided — use [bracketed placeholders] where personal facts are needed)'}\n\n"
            f"CANDIDATE'S ROUGH IDEA / DRAFT ANSWER:\n"
            f"{rough_answer.strip() or '(No rough draft yet — craft a natural spoken framework from their notes)'}\n\n"
            "Generate the Human Interview Coach JSON response now."
        )

        parsed, notice = await self._call_gemini_json(
            system_instruction=system_instruction,
            user_prompt=user_prompt,
            temperature=0.35,
        )

        talking_points = [
            str(x).strip()
            for x in (parsed.get("key_talking_points") or [])
            if str(x).strip()
        ][:5]
        if not talking_points:
            talking_points = [
                "Answer the exact question directly in your first sentence.",
                "Support it with 1-2 real facts from your own timeline.",
                "Stop cleanly without rambling.",
            ]

        avoid_list = [
            str(x).strip()
            for x in (parsed.get("robotic_phrases_to_avoid") or [])
            if str(x).strip()
        ][:5]
        if not avoid_list:
            avoid_list = [
                "Avoid rehearsed buzzwords like 'prestigious university' or 'best education system'.",
                "Avoid reciting your entire resume when asked a narrow question.",
            ]

        likely_fu = str(
            parsed.get("likely_follow_up")
            or "Why this specifically instead of another option?"
        ).strip()

        cross_qs = [
            str(x).strip()
            for x in (parsed.get("cross_questions") or [])
            if str(x).strip()
        ][:4]
        if not cross_qs:
            cross_qs = [likely_fu]

        card = VisaCoachCard(
            id=uuid.uuid4().hex[:12],
            mode=bank.id,
            question=question.strip(),
            rough_answer=rough_answer.strip(),
            what_officer_actually_checks=str(
                parsed.get("what_officer_actually_checks")
                or "Clarity, honesty, and whether your answer matches your documents."
            ).strip(),
            human_answer=str(
                parsed.get("human_answer") or "Keep it brief, direct, and grounded in your real facts."
            ).strip(),
            key_talking_points=talking_points,
            robotic_phrases_to_avoid=avoid_list,
            likely_follow_up=likely_fu,
            cross_questions=cross_qs,
            delivery_tip=str(
                parsed.get("delivery_tip")
                or "Pause one full second, look toward the officer, answer in 1-2 sentences, and stop cleanly."
            ).strip(),
            created_at=datetime.now(timezone.utc).isoformat(),
            retry_notice=notice,
        )
        return card, notice

    async def audit_candidate_notes(
        self,
        bank: QuestionBank,
        candidate_notes: str,
        document_name: Optional[str] = None,
    ) -> tuple[NotesAuditReport, Optional[str]]:
        """1 Gemini call: Audit uploaded resume / DS-160 / prep notes for red flags, timeline overlaps, and top 5 cross-questions."""
        system_instruction = (
            f"You are a veteran {bank.name} interviewer and profile auditor.\n"
            "Inspect ONLY the candidate's uploaded notes/resume for potential interview red flags, "
            "timeline overlaps/gaps, unfinished bracketed placeholders, and the sharpest cross-questions an interviewer will ask.\n\n"
            "STRICT NO-HALLUCINATION RULE:\n"
            "- NEVER invent or assume facts not present in the notes.\n"
            "- Quote or cite the exact note snippet in `evidence_in_notes`.\n"
            "- Every `honest_one_sentence_fix` must be a practical, truthful 1-sentence strategy (using [brackets] if the user still needs to fill a real detail).\n\n"
            "Return ONLY valid JSON with this exact schema:\n"
            "{\n"
            '  "summary": string (2 concise sentences),\n'
            '  "red_flags": [\n'
            "    {\n"
            '      "severity": "high" | "medium" | "low",\n'
            '      "issue": string,\n'
            '      "evidence_in_notes": string,\n'
            '      "honest_one_sentence_fix": string\n'
            "    }\n"
            "  ],\n"
            '  "timeline": [\n'
            "    {\n"
            '      "period": string,\n'
            '      "event": string,\n'
            '      "consistency_note": string\n'
            "    }\n"
            "  ],\n"
            '  "missing_placeholders": [string],\n'
            '  "top_5_cross_questions": [string, string, string, string, string]\n'
            "}"
        )

        user_prompt = (
            f"TARGET MODE: {bank.name}\n"
            f"CANDIDATE NOTES / RESUME:\n{candidate_notes.strip()}\n\n"
            "Perform a rigorous, honest red-flag and timeline consistency audit now."
        )

        parsed, notice = await self._call_gemini_json(
            system_instruction=system_instruction,
            user_prompt=user_prompt,
            temperature=0.25,
        )

        red_flags: list[RedFlagItem] = []
        for rf in (parsed.get("red_flags") or []):
            if isinstance(rf, dict) and rf.get("issue"):
                sev = str(rf.get("severity") or "medium").lower()
                if sev not in {"high", "medium", "low"}:
                    sev = "medium"
                red_flags.append(
                    RedFlagItem(
                        severity=sev,  # type: ignore[arg-type]
                        issue=str(rf.get("issue")).strip(),
                        evidence_in_notes=str(rf.get("evidence_in_notes") or "See uploaded notes").strip(),
                        honest_one_sentence_fix=str(
                            rf.get("honest_one_sentence_fix") or "Prepare a crisp 1-sentence factual explanation."
                        ).strip(),
                    )
                )

        timeline: list[TimelineEntry] = []
        for tl in (parsed.get("timeline") or []):
            if isinstance(tl, dict) and tl.get("event"):
                timeline.append(
                    TimelineEntry(
                        period=str(tl.get("period") or "Date unspecified").strip(),
                        event=str(tl.get("event")).strip(),
                        consistency_note=str(tl.get("consistency_note") or "Verify exact dates match DS-160/resume.").strip(),
                    )
                )

        missing = [str(x).strip() for x in (parsed.get("missing_placeholders") or []) if str(x).strip()][:12]
        top_qs = [str(x).strip() for x in (parsed.get("top_5_cross_questions") or []) if str(x).strip()][:5]

        report = NotesAuditReport(
            id=uuid.uuid4().hex[:12],
            mode=bank.id,
            document_name=document_name,
            summary=str(parsed.get("summary") or "Profile audit completed.").strip(),
            red_flags=red_flags,
            timeline=timeline,
            missing_placeholders=missing,
            top_5_cross_questions=top_qs,
            created_at=datetime.now(timezone.utc).isoformat(),
            retry_notice=notice,
        )
        return report, notice


gemini_service = GeminiInterviewService()
