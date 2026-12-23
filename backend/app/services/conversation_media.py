"""Secure storage, validation, and extraction for multimedia conversation attachments."""

from __future__ import annotations

import hashlib
import io
import os
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import docx
from fastapi import UploadFile
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.models.conversation import ConversationAttachment
from app.services.gemini import (
    GeminiConfigurationError,
    GeminiGenerationError,
    extract_text_from_media_bytes,
    extract_text_from_media_file,
)

AttachmentCategory = Literal["audio", "video", "image", "document"]

DEFAULT_STORAGE_DIR = (
    Path(__file__).resolve().parents[2] / "storage" / "conversation_uploads"
)
INLINE_MEDIA_LIMIT_BYTES = 15 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_BYTES = 30 * 1024 * 1024
MAX_EXTRACTED_TEXT_CHARS = 40_000


@dataclass(frozen=True)
class AttachmentFormatSpec:
    extension: str
    category: AttachmentCategory
    canonical_mime: str
    allowed_client_mimes: frozenset[str]
    max_bytes: int


FORMAT_SPECS: dict[str, AttachmentFormatSpec] = {
    ".mp3": AttachmentFormatSpec(
        extension=".mp3",
        category="audio",
        canonical_mime="audio/mpeg",
        allowed_client_mimes=frozenset(
            {"audio/mpeg", "audio/mp3", "application/octet-stream", ""}
        ),
        max_bytes=25 * 1024 * 1024,
    ),
    ".wav": AttachmentFormatSpec(
        extension=".wav",
        category="audio",
        canonical_mime="audio/wav",
        allowed_client_mimes=frozenset(
            {
                "audio/wav",
                "audio/x-wav",
                "audio/wave",
                "audio/vnd.wave",
                "application/octet-stream",
                "",
            }
        ),
        max_bytes=25 * 1024 * 1024,
    ),
    ".m4a": AttachmentFormatSpec(
        extension=".m4a",
        category="audio",
        canonical_mime="audio/mp4",
        allowed_client_mimes=frozenset(
            {
                "audio/mp4",
                "audio/m4a",
                "audio/x-m4a",
                "audio/aac",
                "application/octet-stream",
                "",
            }
        ),
        max_bytes=25 * 1024 * 1024,
    ),
    ".mp4": AttachmentFormatSpec(
        extension=".mp4",
        category="video",
        canonical_mime="video/mp4",
        allowed_client_mimes=frozenset(
            {"video/mp4", "application/mp4", "application/octet-stream", ""}
        ),
        max_bytes=50 * 1024 * 1024,
    ),
    ".mov": AttachmentFormatSpec(
        extension=".mov",
        category="video",
        canonical_mime="video/quicktime",
        allowed_client_mimes=frozenset(
            {"video/quicktime", "application/octet-stream", ""}
        ),
        max_bytes=50 * 1024 * 1024,
    ),
    ".webm": AttachmentFormatSpec(
        extension=".webm",
        category="video",
        canonical_mime="video/webm",
        allowed_client_mimes=frozenset(
            {"video/webm", "audio/webm", "application/octet-stream", ""}
        ),
        max_bytes=50 * 1024 * 1024,
    ),
    ".jpg": AttachmentFormatSpec(
        extension=".jpg",
        category="image",
        canonical_mime="image/jpeg",
        allowed_client_mimes=frozenset(
            {"image/jpeg", "image/jpg", "image/pjpeg", "application/octet-stream", ""}
        ),
        max_bytes=10 * 1024 * 1024,
    ),
    ".jpeg": AttachmentFormatSpec(
        extension=".jpeg",
        category="image",
        canonical_mime="image/jpeg",
        allowed_client_mimes=frozenset(
            {"image/jpeg", "image/jpg", "image/pjpeg", "application/octet-stream", ""}
        ),
        max_bytes=10 * 1024 * 1024,
    ),
    ".png": AttachmentFormatSpec(
        extension=".png",
        category="image",
        canonical_mime="image/png",
        allowed_client_mimes=frozenset({"image/png", "application/octet-stream", ""}),
        max_bytes=10 * 1024 * 1024,
    ),
    ".webp": AttachmentFormatSpec(
        extension=".webp",
        category="image",
        canonical_mime="image/webp",
        allowed_client_mimes=frozenset({"image/webp", "application/octet-stream", ""}),
        max_bytes=10 * 1024 * 1024,
    ),
    ".pdf": AttachmentFormatSpec(
        extension=".pdf",
        category="document",
        canonical_mime="application/pdf",
        allowed_client_mimes=frozenset(
            {"application/pdf", "application/x-pdf", "application/octet-stream", ""}
        ),
        max_bytes=10 * 1024 * 1024,
    ),
    ".docx": AttachmentFormatSpec(
        extension=".docx",
        category="document",
        canonical_mime=(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ),
        allowed_client_mimes=frozenset(
            {
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "application/zip",
                "application/octet-stream",
                "",
            }
        ),
        max_bytes=10 * 1024 * 1024,
    ),
    ".txt": AttachmentFormatSpec(
        extension=".txt",
        category="document",
        canonical_mime="text/plain",
        allowed_client_mimes=frozenset(
            {"text/plain", "text/markdown", "application/octet-stream", ""}
        ),
        max_bytes=10 * 1024 * 1024,
    ),
}

CATEGORY_ALLOWED_EXTENSIONS: dict[AttachmentCategory, str] = {
    "audio": "MP3, WAV, M4A",
    "video": "MP4, MOV, WebM",
    "image": "JPG, JPEG, PNG, WebP",
    "document": "PDF, DOCX, TXT",
}


class ConversationMediaValidationError(Exception):
    pass


class ConversationMediaProcessingError(Exception):
    pass


def get_storage_root() -> Path:
    configured = os.getenv("CONVERSATION_UPLOAD_DIR", "").strip()
    root = Path(configured).resolve() if configured else DEFAULT_STORAGE_DIR.resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def sanitize_display_filename(raw_filename: str | None) -> str:
    base = Path(raw_filename or "attachment").name
    cleaned = re.sub(r"[\x00-\x1f\x7f<>:\"/\\|?*]+", "_", base).strip(" .")
    return (cleaned or "attachment")[:255]


def _validate_file_signature(ext: str, content: bytes) -> None:
    if not content:
        raise ConversationMediaValidationError("The uploaded file is empty.")

    if ext == ".mp3":
        is_id3 = content.startswith(b"ID3")
        is_frame_sync = (
            len(content) >= 2 and content[0] == 0xFF and (content[1] & 0xE0) == 0xE0
        )
        if not (is_id3 or is_frame_sync):
            raise ConversationMediaValidationError(
                "File content does not match a valid MP3 audio stream."
            )
        return

    if ext == ".wav":
        if len(content) < 12 or content[:4] != b"RIFF" or content[8:12] != b"WAVE":
            raise ConversationMediaValidationError(
                "File content does not match a valid WAV audio header."
            )
        return

    if ext in (".m4a", ".mp4", ".mov"):
        if len(content) < 12 or content[4:8] != b"ftyp":
            raise ConversationMediaValidationError(
                f"File content does not match a valid {ext.upper().lstrip('.')} media container."
            )
        return

    if ext == ".webm":
        if len(content) < 4 or content[:4] != b"\x1a\x45\xdf\xa3":
            raise ConversationMediaValidationError(
                "File content does not match a valid WebM video container."
            )
        return

    if ext in (".jpg", ".jpeg"):
        if len(content) < 3 or content[:3] != b"\xff\xd8\xff":
            raise ConversationMediaValidationError(
                "File content does not match a valid JPEG image."
            )
        return

    if ext == ".png":
        if len(content) < 8 or content[:8] != b"\x89PNG\r\n\x1a\n":
            raise ConversationMediaValidationError(
                "File content does not match a valid PNG image."
            )
        return

    if ext == ".webp":
        if len(content) < 12 or content[:4] != b"RIFF" or content[8:12] != b"WEBP":
            raise ConversationMediaValidationError(
                "File content does not match a valid WebP image."
            )
        return

    if ext == ".pdf":
        if b"%PDF-" not in content[:1024]:
            raise ConversationMediaValidationError(
                "File content does not match a valid PDF document."
            )
        return

    if ext == ".docx":
        if len(content) < 4 or content[:4] != b"PK\x03\x04":
            raise ConversationMediaValidationError(
                "File content does not match a valid DOCX archive."
            )
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                total_uncompressed = sum(info.file_size for info in archive.infolist())
                if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                    raise ConversationMediaValidationError(
                        "DOCX archive exceeds safe uncompressed size limits."
                    )
                if "word/document.xml" not in archive.namelist():
                    raise ConversationMediaValidationError(
                        "The uploaded DOCX file is missing word/document.xml."
                    )
        except zipfile.BadZipFile as error:
            raise ConversationMediaValidationError(
                "The uploaded DOCX file is corrupted or malformed."
            ) from error
        return

    if ext == ".txt":
        if b"\x00" in content[:4096]:
            raise ConversationMediaValidationError(
                "Binary files cannot be uploaded as plain text (.txt)."
            )
        return


def validate_spec_and_metadata(
    filename: str | None,
    client_mime: str | None,
    requested_category: str | None,
) -> tuple[str, AttachmentFormatSpec]:
    safe_name = sanitize_display_filename(filename)
    ext = Path(safe_name).suffix.lower()
    spec = FORMAT_SPECS.get(ext)
    if spec is None:
        raise ConversationMediaValidationError(
            "Unsupported file format. Allowed formats: MP3, WAV, M4A, MP4, MOV, WebM, JPG, JPEG, PNG, WebP, PDF, DOCX, TXT."
        )

    if requested_category:
        normalized_cat = requested_category.strip().lower()
        if normalized_cat not in CATEGORY_ALLOWED_EXTENSIONS:
            raise ConversationMediaValidationError("Unsupported attachment category.")
        if spec.category != normalized_cat:
            raise ConversationMediaValidationError(
                f"File '{safe_name}' does not match the {normalized_cat} category ({CATEGORY_ALLOWED_EXTENSIONS[normalized_cat]})."
            )

    normalized_mime = (client_mime or "").split(";")[0].strip().lower()
    if normalized_mime and normalized_mime not in spec.allowed_client_mimes:
        raise ConversationMediaValidationError(
            f"Unsupported MIME type '{normalized_mime}' for {ext} files."
        )

    return safe_name, spec


async def read_validated_upload(
    upload: UploadFile,
    requested_category: str | None = None,
) -> tuple[str, AttachmentFormatSpec, bytes, str]:
    safe_name, spec = validate_spec_and_metadata(
        upload.filename,
        upload.content_type,
        requested_category,
    )

    chunks: list[bytes] = []
    total_bytes = 0
    chunk_size = 1024 * 1024
    while True:
        chunk = await upload.read(chunk_size)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > spec.max_bytes:
            max_mb = spec.max_bytes // (1024 * 1024)
            raise ConversationMediaValidationError(
                f"{spec.category.capitalize()} files may not exceed {max_mb} MB."
            )
        chunks.append(chunk)

    content = b"".join(chunks)
    _validate_file_signature(spec.extension, content)
    digest = hashlib.sha256(content).hexdigest()
    return safe_name, spec, content, digest


def save_attachment_bytes(
    user_id: str,
    extension: str,
    content: bytes,
) -> tuple[str, Path]:
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", user_id):
        raise ConversationMediaValidationError("Invalid user storage identifier.")
    root = get_storage_root()
    user_dir = (root / user_id).resolve()
    if not user_dir.is_relative_to(root):
        raise ConversationMediaValidationError("Invalid storage path.")
    user_dir.mkdir(parents=True, exist_ok=True)

    stored_filename = f"{uuid.uuid4().hex}{extension}"
    target_path = (user_dir / stored_filename).resolve()
    if not target_path.is_relative_to(user_dir):
        raise ConversationMediaValidationError("Invalid storage target.")

    target_path.write_bytes(content)
    relpath = f"{user_id}/{stored_filename}"
    return relpath, target_path


def resolve_user_attachment_path(
    user_id: str,
    stored_relpath: str,
) -> Path | None:
    root = get_storage_root()
    user_dir = (root / user_id).resolve()
    candidate = (root / stored_relpath).resolve()
    if not candidate.is_relative_to(user_dir):
        return None
    return candidate


def delete_attachment_file(user_id: str, stored_relpath: str) -> None:
    path = resolve_user_attachment_path(user_id, stored_relpath)
    if path is not None and path.is_file():
        try:
            path.unlink()
        except OSError:
            pass


def _decode_txt_bytes(content: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "utf-16", "cp1252"):
        try:
            decoded = content.decode(encoding)
            cleaned = decoded.replace("\r\n", "\n").strip()
            if not cleaned:
                raise ConversationMediaProcessingError(
                    "The text document contains no readable text."
                )
            return cleaned[:MAX_EXTRACTED_TEXT_CHARS]
        except UnicodeDecodeError:
            continue
    raise ConversationMediaProcessingError(
        "Unable to decode the uploaded text document as UTF-8 or Windows-1252."
    )


def _extract_docx_text(content: bytes) -> str:
    try:
        document = docx.Document(io.BytesIO(content))
    except Exception as error:
        raise ConversationMediaProcessingError(
            "Unable to parse the uploaded DOCX document."
        ) from error

    lines: list[str] = []
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            lines.append(text)
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                lines.append(" | ".join(cells))

    combined = "\n".join(lines).strip()
    if not combined:
        raise ConversationMediaProcessingError(
            "The uploaded DOCX document contains no readable text."
        )
    return combined[:MAX_EXTRACTED_TEXT_CHARS]


def _extract_pdf_text(content: bytes, mime_type: str) -> str:
    try:
        reader = PdfReader(io.BytesIO(content))
    except (PdfReadError, Exception) as error:
        raise ConversationMediaProcessingError(
            "The uploaded PDF appears corrupted or unreadable."
        ) from error

    if getattr(reader, "is_encrypted", False):
        raise ConversationMediaProcessingError(
            "Password-protected PDFs are not supported."
        )

    page_texts: list[str] = []
    for page in reader.pages:
        try:
            extracted = (page.extract_text() or "").strip()
        except Exception:
            extracted = ""
        if extracted:
            page_texts.append(extracted)

    combined = "\n\n".join(page_texts).strip()
    if len(combined) >= 40:
        return combined[:MAX_EXTRACTED_TEXT_CHARS]

    # Scanned/image-only PDF fallback via Gemini multimodal extraction
    prompt = (
        "Extract all readable text, headings, and meeting/sales notes from this PDF document verbatim. "
        "Do not invent information or add commentary outside what is written in the document."
    )
    return _run_gemini_media_extraction(
        prompt=prompt,
        mime_type=mime_type,
        data=content,
        file_path=None,
        display_name="pdf-document",
    )


def _run_gemini_media_extraction(
    *,
    prompt: str,
    mime_type: str,
    data: bytes | None,
    file_path: Path | None,
    display_name: str,
) -> str:
    try:
        if data is not None and len(data) <= INLINE_MEDIA_LIMIT_BYTES:
            text = extract_text_from_media_bytes(prompt, data, mime_type)
        elif file_path is not None and file_path.is_file():
            text = extract_text_from_media_file(
                prompt,
                file_path,
                mime_type,
                display_name,
            )
        elif data is not None:
            raise ConversationMediaProcessingError(
                "Media file path is unavailable for upload to AI processing."
            )
        else:
            raise ConversationMediaProcessingError(
                "Attachment bytes are unavailable for AI processing."
            )
    except GeminiConfigurationError as error:
        raise ConversationMediaProcessingError(
            "Gemini is not configured. Set GEMINI_API_KEY in backend/.env to process audio, video, or image attachments."
        ) from error
    except GeminiGenerationError as error:
        raise ConversationMediaProcessingError(str(error)) from error

    cleaned = text.strip()
    if not cleaned:
        raise ConversationMediaProcessingError(
            "No spoken dialogue or readable text could be extracted from the attachment."
        )
    return cleaned[:MAX_EXTRACTED_TEXT_CHARS]


def extract_attachment_text(
    *,
    attachment: ConversationAttachment,
    file_path: Path,
    raw_bytes: bytes | None = None,
) -> str:
    """Extract readable transcript/text from a validated persisted attachment."""
    ext = Path(attachment.original_filename).suffix.lower()
    data = raw_bytes if raw_bytes is not None else file_path.read_bytes()

    if attachment.category == "document":
        if ext == ".txt":
            return _decode_txt_bytes(data)
        if ext == ".docx":
            return _extract_docx_text(data)
        if ext == ".pdf":
            return _extract_pdf_text(data, attachment.mime_type)
        raise ConversationMediaProcessingError("Unsupported document extension.")

    if attachment.category == "image":
        prompt = (
            "Extract all visible text, notes, table values, and key visual context from this image "
            "(for example whiteboard notes, meeting slides, chat screenshots, or pricing sheets) "
            "so it can be analyzed alongside a sales conversation transcript. "
            "Report only facts clearly visible in the image."
        )
        return _run_gemini_media_extraction(
            prompt=prompt,
            mime_type=attachment.mime_type,
            data=data,
            file_path=file_path,
            display_name=attachment.original_filename,
        )

    if attachment.category == "audio":
        prompt = (
            "Transcribe this sales call or meeting audio accurately into clean dialogue text. "
            "Identify speaker turns when clear (e.g. Speaker 1, Speaker 2), preserve numbers, "
            "dates, objections, and commitments faithfully, and do not invent content not heard in the audio."
        )
        return _run_gemini_media_extraction(
            prompt=prompt,
            mime_type=attachment.mime_type,
            data=data if len(data) <= INLINE_MEDIA_LIMIT_BYTES else None,
            file_path=file_path,
            display_name=attachment.original_filename,
        )

    if attachment.category == "video":
        prompt = (
            "Transcribe all spoken dialogue from this sales meeting video accurately, and note any "
            "important on-screen slide titles, pricing figures, or action items shown during the call. "
            "Do not invent facts not heard or seen in the video."
        )
        return _run_gemini_media_extraction(
            prompt=prompt,
            mime_type=attachment.mime_type,
            data=data if len(data) <= INLINE_MEDIA_LIMIT_BYTES else None,
            file_path=file_path,
            display_name=attachment.original_filename,
        )

    raise ConversationMediaProcessingError("Unsupported attachment category.")


def format_attachment_transcript_block(
    attachment: ConversationAttachment,
    extracted_text: str,
) -> str:
    label = attachment.category.upper()
    return f"[{label}: {attachment.original_filename}]\n{extracted_text.strip()}"
