import re
from dataclasses import dataclass
from pathlib import Path
from docx import Document as DocxDocument
from pypdf import PdfReader


SUPPORTED_EXTENSIONS = {".pdf", ".txt", ".md", ".docx"}
MAX_FILE_BYTES = 10 * 1024 * 1024


@dataclass
class ExtractedSegment:
    page_number: int | None
    text: str


class DocumentValidationError(ValueError):
    pass


def normalize_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_document(file_path: str | Path) -> list[ExtractedSegment]:
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise DocumentValidationError("Document file does not exist.")

    ext = path.suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise DocumentValidationError(f"Unsupported file type: {ext}")

    size = path.stat().st_size
    if size == 0:
        raise DocumentValidationError("Document is empty (0 bytes).")
    if size > MAX_FILE_BYTES:
        raise DocumentValidationError("Document exceeds 10 MB size limit.")

    segments: list[ExtractedSegment] = []

    if ext in {".txt", ".md"}:
        try:
            raw = path.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            raise DocumentValidationError("Text/Markdown file is not valid UTF-8.") from exc
        norm = normalize_text(raw)
        if norm:
            segments.append(ExtractedSegment(page_number=1, text=norm))

    elif ext == ".pdf":
        try:
            reader = PdfReader(str(path))
            for idx, page in enumerate(reader.pages, start=1):
                txt = normalize_text(page.extract_text() or "")
                if txt:
                    segments.append(ExtractedSegment(page_number=idx, text=txt))
        except Exception as exc:
            raise DocumentValidationError(f"Malformed PDF file: {exc}") from exc

    elif ext == ".docx":
        try:
            doc = DocxDocument(str(path))
            full_text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
            norm = normalize_text(full_text)
            if norm:
                segments.append(ExtractedSegment(page_number=1, text=norm))
        except Exception as exc:
            raise DocumentValidationError(f"Malformed DOCX file: {exc}") from exc

    if not segments:
        raise DocumentValidationError("No extractable text found in document.")

    return segments
