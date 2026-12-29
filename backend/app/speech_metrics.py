import re
from collections import Counter
from typing import Optional
from .models import SpeechSummary, TurnRecord


# Hesitation & verbal filler patterns (case-insensitive, word boundaries)
FILLER_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("um", re.compile(r"\b(?:um+|umm+)\b", re.IGNORECASE)),
    ("uh", re.compile(r"\b(?:uh+|uhh+|er+|erm+)\b", re.IGNORECASE)),
    ("like", re.compile(r"\blike\b", re.IGNORECASE)),
    ("you know", re.compile(r"\byou\s+know\b", re.IGNORECASE)),
    ("i mean", re.compile(r"\bi\s+mean\b", re.IGNORECASE)),
    ("basically", re.compile(r"\bbasically\b", re.IGNORECASE)),
    ("actually", re.compile(r"\bactually\b", re.IGNORECASE)),
    ("literally", re.compile(r"\bliterally\b", re.IGNORECASE)),
    ("sort of", re.compile(r"\bsort\s+of\b", re.IGNORECASE)),
    ("kind of", re.compile(r"\bkind\s+of\b", re.IGNORECASE)),
    ("okay so", re.compile(r"\bokay\s+so\b", re.IGNORECASE)),
    ("right", re.compile(r"(?:,\s*right\b|\bright\?)", re.IGNORECASE)),
]

TEXT_PAUSE_PATTERN = re.compile(r"(?:\.{3,}|\[pause\]|\(pause\))", re.IGNORECASE)
WORD_PATTERN = re.compile(r"\b[\w'-]+\b")


def analyze_answer_metrics(
    answer: str,
    duration_sec: Optional[float] = None,
    client_long_pauses: int = 0,
) -> dict:
    clean = (answer or "").strip()
    words = WORD_PATTERN.findall(clean)
    word_count = len(words)

    filler_counts: dict[str, int] = {}
    total_fillers = 0
    for label, pattern in FILLER_PATTERNS:
        matches = pattern.findall(clean)
        if matches:
            filler_counts[label] = len(matches)
            total_fillers += len(matches)

    text_pauses = len(TEXT_PAUSE_PATTERN.findall(clean))
    long_pause_count = max(0, int(client_long_pauses)) + text_pauses

    wpm: Optional[float] = None
    if duration_sec is not None and duration_sec >= 1.0 and word_count > 0:
        wpm = round((word_count / duration_sec) * 60.0, 1)

    return {
        "word_count": word_count,
        "wpm": wpm,
        "filler_count": total_fillers,
        "filler_words": filler_counts,
        "long_pause_count": long_pause_count,
    }


def summarize_session_speech(turns: list[TurnRecord]) -> SpeechSummary:
    answered = [t for t in turns if t.answer is not None and t.answer.strip() != ""]
    if not answered:
        return SpeechSummary()

    total_words = sum(t.word_count for t in answered)
    avg_words = round(total_words / len(answered), 1)

    timed_turns = [t for t in answered if t.wpm is not None and t.wpm > 0]
    avg_wpm: Optional[float] = None
    if timed_turns:
        avg_wpm = round(sum(t.wpm for t in timed_turns if t.wpm is not None) / len(timed_turns), 1)

    filler_counter: Counter[str] = Counter()
    for t in answered:
        for word, count in t.filler_words.items():
            filler_counter[word] += count

    total_fillers = sum(t.filler_count for t in answered)
    total_pauses = sum(t.long_pause_count for t in answered)
    interrupted_count = sum(1 for t in answered if t.interrupted)

    return SpeechSummary(
        answered_questions=len(answered),
        total_words=total_words,
        avg_words_per_answer=avg_words,
        avg_wpm=avg_wpm,
        total_filler_words=total_fillers,
        filler_breakdown=dict(filler_counter.most_common()),
        total_long_pauses=total_pauses,
        interrupted_answers=interrupted_count,
    )
