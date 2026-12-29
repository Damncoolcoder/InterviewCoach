import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator, Optional

from .config import settings
from .models import (
    BodyLanguageSummary,
    CandidateProfile,
    InteractionMode,
    NotesAuditReport,
    ProgressResponse,
    SessionListItem,
    SessionReport,
    SessionResponse,
    StrictnessLevel,
    TurnRecord,
    VisaCoachCard,
)
from .question_bank import load_question_bank


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path) if db_path is not None else settings.resolved_db_path

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    mode TEXT NOT NULL,
                    interaction_mode TEXT NOT NULL DEFAULT 'text',
                    status TEXT NOT NULL DEFAULT 'in_progress',
                    document_name TEXT,
                    candidate_notes TEXT NOT NULL DEFAULT '',
                    max_questions INTEGER NOT NULL DEFAULT 6,
                    api_calls_used INTEGER NOT NULL DEFAULT 0,
                    body_language_json TEXT,
                    report_json TEXT,
                    created_at TEXT NOT NULL,
                    completed_at TEXT
                );

                CREATE TABLE IF NOT EXISTS turns (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    turn_index INTEGER NOT NULL,
                    question TEXT NOT NULL,
                    topic TEXT,
                    is_follow_up INTEGER NOT NULL DEFAULT 0,
                    answer TEXT,
                    answer_duration_sec REAL,
                    word_count INTEGER NOT NULL DEFAULT 0,
                    wpm REAL,
                    filler_count INTEGER NOT NULL DEFAULT 0,
                    filler_words_json TEXT NOT NULL DEFAULT '{}',
                    long_pause_count INTEGER NOT NULL DEFAULT 0,
                    interrupted INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    UNIQUE(session_id, turn_index)
                );

                CREATE INDEX IF NOT EXISTS idx_turns_session_idx
                    ON turns(session_id, turn_index);

                CREATE TABLE IF NOT EXISTS coach_cards (
                    id TEXT PRIMARY KEY,
                    mode TEXT NOT NULL DEFAULT 'f1_visa',
                    question TEXT NOT NULL,
                    rough_answer TEXT NOT NULL DEFAULT '',
                    card_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS profiles (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    mode TEXT NOT NULL DEFAULT 'f1_visa',
                    document_name TEXT,
                    notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audits (
                    id TEXT PRIMARY KEY,
                    mode TEXT NOT NULL DEFAULT 'f1_visa',
                    document_name TEXT,
                    audit_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )
            # Safe additive migration for strictness column on existing DBs
            cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(sessions)").fetchall()
            }
            if "strictness" not in cols:
                conn.execute(
                    "ALTER TABLE sessions ADD COLUMN strictness TEXT NOT NULL DEFAULT 'realistic'"
                )

    def create_session(
        self,
        mode: str,
        interaction_mode: InteractionMode,
        candidate_notes: str,
        document_name: Optional[str],
        max_questions: int,
        strictness: StrictnessLevel = "realistic",
    ) -> str:
        session_id = uuid.uuid4().hex[:12]
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO sessions (
                    id, mode, interaction_mode, strictness, status, document_name,
                    candidate_notes, max_questions, api_calls_used, created_at
                ) VALUES (?, ?, ?, ?, 'in_progress', ?, ?, ?, 0, ?)
                """,
                (
                    session_id,
                    mode,
                    interaction_mode,
                    strictness,
                    document_name,
                    candidate_notes,
                    max_questions,
                    now,
                ),
            )
        return session_id

    def add_turn(
        self,
        session_id: str,
        turn_index: int,
        question: str,
        topic: Optional[str] = None,
        is_follow_up: bool = False,
    ) -> TurnRecord:
        now = utc_now_iso()
        with self.connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO turns (
                    session_id, turn_index, question, topic, is_follow_up, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (session_id, turn_index, question, topic, 1 if is_follow_up else 0, now),
            )
            row_id = cursor.lastrowid
        return TurnRecord(
            id=row_id,
            turn_index=turn_index,
            question=question,
            topic=topic,
            is_follow_up=is_follow_up,
            created_at=now,
        )

    def save_answer(
        self,
        session_id: str,
        turn_index: int,
        answer: str,
        answer_duration_sec: Optional[float],
        metrics: dict,
        interrupted: bool,
    ) -> TurnRecord:
        with self.connect() as conn:
            conn.execute(
                """
                UPDATE turns
                SET answer = ?,
                    answer_duration_sec = ?,
                    word_count = ?,
                    wpm = ?,
                    filler_count = ?,
                    filler_words_json = ?,
                    long_pause_count = ?,
                    interrupted = ?
                WHERE session_id = ? AND turn_index = ?
                """,
                (
                    answer,
                    answer_duration_sec,
                    metrics["word_count"],
                    metrics["wpm"],
                    metrics["filler_count"],
                    json.dumps(metrics["filler_words"]),
                    metrics["long_pause_count"],
                    1 if interrupted else 0,
                    session_id,
                    turn_index,
                ),
            )
            row = conn.execute(
                "SELECT * FROM turns WHERE session_id = ? AND turn_index = ?",
                (session_id, turn_index),
            ).fetchone()
        if row is None:
            raise KeyError(f"Turn {turn_index} not found in session {session_id}")
        return self._row_to_turn(row)

    def increment_api_calls(self, session_id: str, delta: int = 1) -> int:
        with self.connect() as conn:
            conn.execute(
                "UPDATE sessions SET api_calls_used = api_calls_used + ? WHERE id = ?",
                (delta, session_id),
            )
            row = conn.execute(
                "SELECT api_calls_used FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return int(row["api_calls_used"]) if row else 0

    def save_body_language(
        self, session_id: str, body_language: BodyLanguageSummary
    ) -> None:
        with self.connect() as conn:
            conn.execute(
                "UPDATE sessions SET body_language_json = ? WHERE id = ?",
                (body_language.model_dump_json(), session_id),
            )

    def complete_session(
        self,
        session_id: str,
        report: SessionReport,
        body_language: Optional[BodyLanguageSummary] = None,
    ) -> None:
        now = utc_now_iso()
        with self.connect() as conn:
            if body_language is not None:
                conn.execute(
                    """
                    UPDATE sessions
                    SET status = 'completed',
                        report_json = ?,
                        body_language_json = ?,
                        completed_at = ?
                    WHERE id = ?
                    """,
                    (
                        report.model_dump_json(),
                        body_language.model_dump_json(),
                        now,
                        session_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    UPDATE sessions
                    SET status = 'completed',
                        report_json = ?,
                        completed_at = ?
                    WHERE id = ?
                    """,
                    (report.model_dump_json(), now, session_id),
                )

    def delete_session(self, session_id: str) -> bool:
        with self.connect() as conn:
            cursor = conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
            return cursor.rowcount > 0

    def save_coach_card(self, card: VisaCoachCard) -> VisaCoachCard:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO coach_cards (id, mode, question, rough_answer, card_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    card.id,
                    card.mode,
                    card.question,
                    card.rough_answer,
                    card.model_dump_json(exclude={"retry_notice"}),
                    card.created_at,
                ),
            )
        return card

    def list_coach_cards(self, limit: int = 50) -> list[VisaCoachCard]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT card_json FROM coach_cards ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        cards: list[VisaCoachCard] = []
        for r in rows:
            try:
                cards.append(VisaCoachCard.model_validate_json(r["card_json"]))
            except Exception:
                pass
        return cards

    def delete_coach_card(self, card_id: str) -> bool:
        with self.connect() as conn:
            cursor = conn.execute("DELETE FROM coach_cards WHERE id = ?", (card_id,))
            return cursor.rowcount > 0

    def save_profile(
        self,
        name: str,
        mode: str,
        notes: str,
        document_name: Optional[str] = None,
    ) -> CandidateProfile:
        profile_id = uuid.uuid4().hex[:12]
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO profiles (id, name, mode, document_name, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (profile_id, name.strip(), mode, document_name, notes, now, now),
            )
        return CandidateProfile(
            id=profile_id,
            name=name.strip(),
            mode=mode,
            document_name=document_name,
            notes=notes,
            created_at=now,
            updated_at=now,
        )

    def list_profiles(self, limit: int = 50) -> list[CandidateProfile]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM profiles ORDER BY updated_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            CandidateProfile(
                id=r["id"],
                name=r["name"],
                mode=r["mode"],
                document_name=r["document_name"],
                notes=r["notes"],
                created_at=r["created_at"],
                updated_at=r["updated_at"],
            )
            for r in rows
        ]

    def delete_profile(self, profile_id: str) -> bool:
        with self.connect() as conn:
            cursor = conn.execute("DELETE FROM profiles WHERE id = ?", (profile_id,))
            return cursor.rowcount > 0

    def save_audit(self, audit: NotesAuditReport) -> NotesAuditReport:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO audits (id, mode, document_name, audit_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    audit.id,
                    audit.mode,
                    audit.document_name,
                    audit.model_dump_json(exclude={"retry_notice"}),
                    audit.created_at,
                ),
            )
        return audit

    def list_audits(self, limit: int = 30) -> list[NotesAuditReport]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT audit_json FROM audits ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        out: list[NotesAuditReport] = []
        for r in rows:
            try:
                out.append(NotesAuditReport.model_validate_json(r["audit_json"]))
            except Exception:
                pass
        return out

    def delete_audit(self, audit_id: str) -> bool:
        with self.connect() as conn:
            cursor = conn.execute("DELETE FROM audits WHERE id = ?", (audit_id,))
            return cursor.rowcount > 0

    def export_backup(self) -> dict:
        with self.connect() as conn:
            profiles = [dict(r) for r in conn.execute("SELECT * FROM profiles ORDER BY created_at ASC").fetchall()]
            coach_cards = [dict(r) for r in conn.execute("SELECT * FROM coach_cards ORDER BY created_at ASC").fetchall()]
            audits = [dict(r) for r in conn.execute("SELECT * FROM audits ORDER BY created_at ASC").fetchall()]
            sessions = [dict(r) for r in conn.execute("SELECT * FROM sessions ORDER BY created_at ASC").fetchall()]
            turns = [dict(r) for r in conn.execute("SELECT * FROM turns ORDER BY id ASC").fetchall()]
        return {
            "app": "InterviewCoach",
            "version": 1,
            "exported_at": utc_now_iso(),
            "profiles": profiles,
            "coach_cards": coach_cards,
            "audits": audits,
            "sessions": sessions,
            "turns": turns,
        }

    def import_backup(self, data: dict) -> dict:
        counts = {"profiles": 0, "coach_cards": 0, "audits": 0, "sessions": 0, "turns": 0}
        with self.connect() as conn:
            for p in data.get("profiles") or []:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO profiles
                    (id, name, mode, document_name, notes, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        p.get("id") or uuid.uuid4().hex[:12],
                        p.get("name") or "Imported Profile",
                        p.get("mode") or "f1_visa",
                        p.get("document_name"),
                        p.get("notes") or "",
                        p.get("created_at") or utc_now_iso(),
                        p.get("updated_at") or utc_now_iso(),
                    ),
                )
                counts["profiles"] += cur.rowcount

            for c in data.get("coach_cards") or []:
                if not c.get("card_json"):
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO coach_cards
                    (id, mode, question, rough_answer, card_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        c.get("id") or uuid.uuid4().hex[:12],
                        c.get("mode") or "f1_visa",
                        c.get("question") or "",
                        c.get("rough_answer") or "",
                        c["card_json"],
                        c.get("created_at") or utc_now_iso(),
                    ),
                )
                counts["coach_cards"] += cur.rowcount

            for a in data.get("audits") or []:
                if not a.get("audit_json"):
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO audits
                    (id, mode, document_name, audit_json, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        a.get("id") or uuid.uuid4().hex[:12],
                        a.get("mode") or "f1_visa",
                        a.get("document_name"),
                        a["audit_json"],
                        a.get("created_at") or utc_now_iso(),
                    ),
                )
                counts["audits"] += cur.rowcount

            for s in data.get("sessions") or []:
                if not s.get("id"):
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO sessions
                    (id, mode, interaction_mode, strictness, status, document_name,
                     candidate_notes, max_questions, api_calls_used, body_language_json,
                     report_json, created_at, completed_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        s["id"],
                        s.get("mode") or "f1_visa",
                        s.get("interaction_mode") or "text",
                        s.get("strictness") or "realistic",
                        s.get("status") or "completed",
                        s.get("document_name"),
                        s.get("candidate_notes") or "",
                        int(s.get("max_questions") or 6),
                        int(s.get("api_calls_used") or 0),
                        s.get("body_language_json"),
                        s.get("report_json"),
                        s.get("created_at") or utc_now_iso(),
                        s.get("completed_at"),
                    ),
                )
                counts["sessions"] += cur.rowcount

            for t in data.get("turns") or []:
                if not t.get("session_id") or t.get("turn_index") is None:
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO turns
                    (session_id, turn_index, question, topic, is_follow_up, answer,
                     answer_duration_sec, word_count, wpm, filler_count,
                     filler_words_json, long_pause_count, interrupted, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        t["session_id"],
                        int(t["turn_index"]),
                        t.get("question") or "",
                        t.get("topic"),
                        int(t.get("is_follow_up") or 0),
                        t.get("answer"),
                        t.get("answer_duration_sec"),
                        int(t.get("word_count") or 0),
                        t.get("wpm"),
                        int(t.get("filler_count") or 0),
                        t.get("filler_words_json") or "{}",
                        int(t.get("long_pause_count") or 0),
                        int(t.get("interrupted") or 0),
                        t.get("created_at") or utc_now_iso(),
                    ),
                )
                counts["turns"] += cur.rowcount
        return counts

    def get_session(self, session_id: str) -> Optional[SessionResponse]:
        with self.connect() as conn:
            s_row = conn.execute(
                "SELECT * FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if s_row is None:
                return None
            t_rows = conn.execute(
                "SELECT * FROM turns WHERE session_id = ? ORDER BY turn_index ASC",
                (session_id,),
            ).fetchall()

        turns = [self._row_to_turn(r) for r in t_rows]
        report = (
            SessionReport.model_validate_json(s_row["report_json"])
            if s_row["report_json"]
            else None
        )
        body_lang = (
            BodyLanguageSummary.model_validate_json(s_row["body_language_json"])
            if s_row["body_language_json"]
            else None
        )
        try:
            mode_name = load_question_bank(s_row["mode"]).name
        except KeyError:
            mode_name = s_row["mode"]

        return SessionResponse(
            id=s_row["id"],
            mode=s_row["mode"],
            mode_name=mode_name,
            interaction_mode=s_row["interaction_mode"],
            strictness=s_row["strictness"] if "strictness" in s_row.keys() and s_row["strictness"] else "realistic",
            status=s_row["status"],
            document_name=s_row["document_name"],
            candidate_notes=s_row["candidate_notes"],
            max_questions=s_row["max_questions"],
            api_calls_used=s_row["api_calls_used"],
            created_at=s_row["created_at"],
            completed_at=s_row["completed_at"],
            turns=turns,
            report=report,
            body_language=body_lang,
        )

    def list_sessions(self, limit: int = 50) -> list[SessionListItem]:
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT s.*,
                       COUNT(CASE WHEN t.answer IS NOT NULL AND TRIM(t.answer) != '' THEN 1 END) AS answered_count,
                       COALESCE(SUM(t.filler_count), 0) AS total_fillers,
                       COALESCE(SUM(t.long_pause_count), 0) AS total_pauses
                FROM sessions s
                LEFT JOIN turns t ON t.session_id = s.id
                GROUP BY s.id
                ORDER BY s.created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()

        items: list[SessionListItem] = []
        mode_names: dict[str, str] = {}
        for r in rows:
            mode = r["mode"]
            if mode not in mode_names:
                try:
                    mode_names[mode] = load_question_bank(mode).name
                except KeyError:
                    mode_names[mode] = mode

            clarity = relevance = consistency = None
            if r["report_json"]:
                try:
                    rep = json.loads(r["report_json"])
                    clarity = rep.get("overall_clarity")
                    relevance = rep.get("overall_relevance")
                    consistency = rep.get("overall_consistency")
                except json.JSONDecodeError:
                    pass

            items.append(
                SessionListItem(
                    id=r["id"],
                    mode=mode,
                    mode_name=mode_names[mode],
                    interaction_mode=r["interaction_mode"],
                    status=r["status"],
                    document_name=r["document_name"],
                    created_at=r["created_at"],
                    completed_at=r["completed_at"],
                    answered_count=int(r["answered_count"]),
                    api_calls_used=int(r["api_calls_used"]),
                    overall_clarity=clarity,
                    overall_relevance=relevance,
                    overall_consistency=consistency,
                    total_filler_words=int(r["total_fillers"]),
                    total_long_pauses=int(r["total_pauses"]),
                )
            )
        return items

    def get_progress(self) -> ProgressResponse:
        history = self.list_sessions(limit=100)
        completed = [h for h in history if h.status == "completed" and h.overall_clarity is not None]

        def avg(vals: list[float]) -> Optional[float]:
            if not vals:
                return None
            return round(sum(vals) / len(vals), 2)

        averages = {
            "clarity": avg([h.overall_clarity for h in completed if h.overall_clarity is not None]),
            "relevance": avg([h.overall_relevance for h in completed if h.overall_relevance is not None]),
            "consistency": avg([h.overall_consistency for h in completed if h.overall_consistency is not None]),
            "filler_words": avg([float(h.total_filler_words) for h in completed]),
            "long_pauses": avg([float(h.total_long_pauses) for h in completed]),
        }
        return ProgressResponse(
            total_sessions=len(history),
            completed_sessions=len(completed),
            averages=averages,
            history=history,
        )

    @staticmethod
    def _row_to_turn(row: sqlite3.Row) -> TurnRecord:
        try:
            fillers = json.loads(row["filler_words_json"] or "{}")
        except json.JSONDecodeError:
            fillers = {}
        return TurnRecord(
            id=row["id"],
            turn_index=row["turn_index"],
            question=row["question"],
            topic=row["topic"],
            is_follow_up=bool(row["is_follow_up"]),
            answer=row["answer"],
            answer_duration_sec=row["answer_duration_sec"],
            word_count=int(row["word_count"] or 0),
            wpm=row["wpm"],
            filler_count=int(row["filler_count"] or 0),
            filler_words=fillers,
            long_pause_count=int(row["long_pause_count"] or 0),
            interrupted=bool(row["interrupted"]),
            created_at=row["created_at"],
        )


db = Database()
