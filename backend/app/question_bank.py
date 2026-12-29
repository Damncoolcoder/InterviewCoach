import json
from pathlib import Path
from .config import BACKEND_DIR
from .models import QuestionBank, UpdateQuestionBankRequest

QUESTION_BANKS_DIR = BACKEND_DIR / "question_banks"
ORDERED_MODE_IDS = ["f1_visa", "software_engineer", "data_annotation", "hr"]


def _mode_path(mode_id: str) -> Path:
    safe_id = "".join(c for c in mode_id if c.isalnum() or c == "_")
    return QUESTION_BANKS_DIR / f"{safe_id}.json"


def list_question_banks() -> list[QuestionBank]:
    banks: list[QuestionBank] = []
    seen: set[str] = set()

    for mode_id in ORDERED_MODE_IDS:
        path = _mode_path(mode_id)
        if path.exists():
            banks.append(load_question_bank(mode_id))
            seen.add(mode_id)

    for path in sorted(QUESTION_BANKS_DIR.glob("*.json")):
        mode_id = path.stem
        if mode_id not in seen:
            banks.append(load_question_bank(mode_id))

    return banks


def load_question_bank(mode_id: str) -> QuestionBank:
    path = _mode_path(mode_id)
    if not path.exists():
        raise KeyError(f"Unknown interview mode '{mode_id}'")
    data = json.loads(path.read_text(encoding="utf-8"))
    return QuestionBank.model_validate(data)


def update_question_bank(mode_id: str, payload: UpdateQuestionBankRequest) -> QuestionBank:
    bank = load_question_bank(mode_id)
    updated_data = bank.model_dump()
    updated_data["categories"] = [c.model_dump() for c in payload.categories]
    if payload.tips is not None:
        updated_data["tips"] = payload.tips
    if payload.research_topics is not None:
        updated_data["research_topics"] = payload.research_topics

    validated = QuestionBank.model_validate(updated_data)
    path = _mode_path(mode_id)
    path.write_text(json.dumps(validated.model_dump(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return validated
