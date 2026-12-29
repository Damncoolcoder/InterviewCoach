import io
from pathlib import Path
from pypdf import PdfReader

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_EXTRACTED_CHARS = 18000


class DocumentParseError(ValueError):
    """Raised when an uploaded resume/notes file cannot be read."""


def extract_text_from_upload(filename: str, raw_bytes: bytes) -> tuple[str, bool]:
    if not raw_bytes:
        raise DocumentParseError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise DocumentParseError("File exceeds 5 MB limit.")

    ext = Path(filename or "").suffix.lower()
    if ext == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            pages_text: list[str] = []
            for idx, page in enumerate(reader.pages):
                text = (page.extract_text() or "").strip()
                if text:
                    pages_text.append(text)
                if sum(len(p) for p in pages_text) >= MAX_EXTRACTED_CHARS + 1000:
                    break
            combined = "\n\n".join(pages_text).strip()
        except Exception as exc:
            raise DocumentParseError(f"Could not read PDF file: {exc}") from exc

        if not combined:
            raise DocumentParseError(
                "No selectable text was found in this PDF. If it is a scanned image PDF, "
                "please paste your notes as text or upload a text-based PDF."
            )
    elif ext in {".txt", ".md", ".markdown", ".csv", ".json", ""}:
        try:
            combined = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            combined = raw_bytes.decode("latin-1", errors="replace")
        combined = combined.strip()
        if not combined:
            raise DocumentParseError("Uploaded text file has no readable content.")
    else:
        raise DocumentParseError(
            f"Unsupported file type '{ext}'. Please upload a .pdf, .txt, or .md file."
        )

    truncated = False
    if len(combined) > MAX_EXTRACTED_CHARS:
        combined = combined[:MAX_EXTRACTED_CHARS].rstrip() + "\n\n[Truncated for API token efficiency]"
        truncated = True

    return combined, truncated
