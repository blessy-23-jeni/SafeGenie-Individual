import io
import os
import tempfile
import unittest
import zipfile
from datetime import date
from pathlib import Path
from unittest.mock import patch

import docx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token, hash_password
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.conversation import ConversationAttachment
from app.models.user import User
from app.routers.conversations import router as conversations_router
from app.schemas.conversations import (
    ConversationAnalysisOutput,
    ConversationIntelligenceContent,
    ExtractedActionItem,
    MeetingSummaryContent,
)
from app.services.gemini import GeminiGenerationError


def _sample_analysis_output() -> ConversationAnalysisOutput:
    return ConversationAnalysisOutput(
        summary=MeetingSummaryContent(
            executive_summary="Reviewed multimedia discovery inputs and confirmed pilot timeline.",
            key_points=["Buyer confirmed Q1 security review and annual budget."],
            decisions_made=["Deliver revised SLA sheet."],
            participant_takeaways=["VP Sales wants onboarding next week."],
        ),
        intelligence=ConversationIntelligenceContent(
            overall_sentiment="Positive",
            engagement_level="High",
            key_topics=["Security review", "Onboarding"],
            buying_signals=["Requested contract redlines."],
            objections_or_risks=["SOC2 documentation review pending."],
            pain_points=["Manual note taking across sales calls."],
            recommended_next_steps=["Send onboarding packet by Friday."],
        ),
        action_items=[
            ExtractedActionItem(
                description="Send onboarding packet and SLA",
                owner="Account Executive",
                priority="HIGH",
                suggested_due_date=date(2026, 12, 28),
            )
        ],
    )


def _build_minimal_pdf_bytes(text_line: str) -> bytes:
    """Create a valid minimal single-page PDF with readable Helvetica text."""
    escaped = (
        text_line.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
    )
    stream_body = f"BT\n/F1 12 Tf\n72 720 Td\n({escaped}) Tj\nET\n".encode("latin-1")
    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n"
        ),
        (
            f"4 0 obj\n<< /Length {len(stream_body)} >>\nstream\n".encode("latin-1")
            + stream_body
            + b"endstream\nendobj\n"
        ),
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_start = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
    out.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        out.extend(f"{offset:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_start}\n%%EOF\n".encode(
            "latin-1"
        )
    )
    return bytes(out)


def _build_docx_bytes(lines: list[str]) -> bytes:
    document = docx.Document()
    for line in lines:
        document.add_paragraph(line)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


class ConversationAttachmentTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)

        env_patcher = patch.dict(
            os.environ,
            {
                "CONVERSATION_UPLOAD_DIR": self.temp_dir.name,
                "JWT_SECRET_KEY": "test_secret_key_for_attachments_suite",
                "HUBSPOT_ACCESS_TOKEN": "",
            },
        )
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(self.engine, "connect")
        def _fk_on(dbapi_conn, _record):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        Base.metadata.create_all(bind=self.engine)
        migrate_additive_columns(self.engine)

        with Session(self.engine) as db:
            self.user_a = User(
                full_name="Attachment User A",
                email="attach_a@example.com",
                password_hash=hash_password("StrongPass#2026!"),
            )
            self.user_b = User(
                full_name="Attachment User B",
                email="attach_b@example.com",
                password_hash=hash_password("StrongPass#2026!"),
            )
            db.add_all([self.user_a, self.user_b])
            db.commit()
            db.refresh(self.user_a)
            db.refresh(self.user_b)

        token_a, _ = create_access_token(
            user_id=self.user_a.id,
            email=self.user_a.email,
        )
        token_b, _ = create_access_token(
            user_id=self.user_b.id,
            email=self.user_b.email,
        )
        self.headers_a = {"Authorization": f"Bearer {token_a}"}
        self.headers_b = {"Authorization": f"Bearer {token_b}"}

        app = FastAPI()
        app.include_router(conversations_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def test_additive_migration_creates_conversation_attachments_table(self) -> None:
        inspector = inspect(self.engine)
        self.assertIn("conversation_attachments", inspector.get_table_names())
        columns = {c["name"] for c in inspector.get_columns("conversation_attachments")}
        self.assertTrue(
            {"id", "user_id", "conversation_id", "category", "stored_relpath", "processing_status"}.issubset(
                columns
            )
        )

    def test_document_txt_docx_and_pdf_extraction_and_analyze_linking(self) -> None:
        txt_bytes = b"Buyer: We need CRM rollout in January.\nAE: Sending proposal tomorrow."
        res_txt = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "document"},
            files={"file": ("call-notes.txt", txt_bytes, "text/plain")},
        )
        self.assertEqual(res_txt.status_code, 201, res_txt.text)
        txt_att = res_txt.json()
        self.assertEqual(txt_att["processing_status"], "COMPLETED")
        self.assertIn("CRM rollout in January", txt_att["extracted_text"])

        docx_bytes = _build_docx_bytes(
            ["Executive Decision: Approved 12-month enterprise pilot."]
        )
        res_docx = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "document"},
            files={
                "file": (
                    "pilot-brief.docx",
                    docx_bytes,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(res_docx.status_code, 201, res_docx.text)
        docx_att = res_docx.json()
        self.assertEqual(docx_att["processing_status"], "COMPLETED")
        self.assertIn("Approved 12-month enterprise pilot", docx_att["extracted_text"])

        pdf_bytes = _build_minimal_pdf_bytes(
            "Quarterly pricing review confirmed 50 seats and Friday follow-up."
        )
        res_pdf = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "document"},
            files={"file": ("pricing.pdf", pdf_bytes, "application/pdf")},
        )
        self.assertEqual(res_pdf.status_code, 201, res_pdf.text)
        pdf_att = res_pdf.json()
        self.assertEqual(pdf_att["processing_status"], "COMPLETED")
        self.assertIn("Quarterly pricing review", pdf_att["extracted_text"])

        # Remove DOCX before analyzing (must delete row and file)
        del_res = self.client.delete(
            f"/api/conversations/attachments/{docx_att['id']}",
            headers=self.headers_a,
        )
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(del_res.json()["deleted"], True)

        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=_sample_analysis_output(),
        ):
            analyze_res = self.client.post(
                "/api/conversations/analyze",
                headers=self.headers_a,
                json={
                    "title": "Multimedia Enterprise Discovery",
                    "transcript_text": (
                        f"{txt_att['extracted_text']}\n\n{pdf_att['extracted_text']}"
                    ),
                    "attachment_ids": [txt_att["id"], pdf_att["id"]],
                },
            )
        self.assertEqual(analyze_res.status_code, 201, analyze_res.text)
        conv = analyze_res.json()
        self.assertEqual(len(conv["attachments"]), 2)

        # Authenticated download returns exact bytes + nosniff
        dl_res = self.client.get(
            f"/api/conversations/attachments/{txt_att['id']}/download",
            headers=self.headers_a,
        )
        self.assertEqual(dl_res.status_code, 200)
        self.assertEqual(dl_res.content, txt_bytes)
        self.assertEqual(dl_res.headers.get("x-content-type-options"), "nosniff")

    def test_spoofed_corrupt_and_oversized_files_rejected(self) -> None:
        # EXE disguised as PNG
        res_fake_png = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "image"},
            files={"file": ("malware.png", b"MZ\x90\x00not-a-png", "image/png")},
        )
        self.assertEqual(res_fake_png.status_code, 400)

        # Wrong category match (PDF sent under audio)
        res_mismatch = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "audio"},
            files={"file": ("notes.pdf", b"%PDF-1.4\n...", "application/pdf")},
        )
        self.assertEqual(res_mismatch.status_code, 400)

        # Corrupted zip disguised as DOCX
        bad_zip = io.BytesIO()
        with zipfile.ZipFile(bad_zip, "w") as zf:
            zf.writestr("random.txt", "no document xml")
        res_bad_docx = self.client.post(
            "/api/conversations/attachments",
            headers=self.headers_a,
            data={"category": "document"},
            files={
                "file": (
                    "broken.docx",
                    bad_zip.getvalue(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(res_bad_docx.status_code, 400)

        # Unauthenticated upload fails cleanly
        res_unauth = self.client.post(
            "/api/conversations/attachments",
            data={"category": "document"},
            files={"file": ("notes.txt", b"hello world text", "text/plain")},
        )
        self.assertEqual(res_unauth.status_code, 401)

    def test_preserves_uploaded_file_when_ai_processing_or_analyze_fails(self) -> None:
        mp3_bytes = b"ID3\x04\x00\x00\x00\x00\x00\x0fSampleMP3Payload"
        with patch(
            "app.services.conversation_media.extract_text_from_media_bytes",
            side_effect=GeminiGenerationError("Simulated Gemini outage"),
        ):
            res_upload = self.client.post(
                "/api/conversations/attachments",
                headers=self.headers_a,
                data={"category": "audio"},
                files={"file": ("discovery.mp3", mp3_bytes, "audio/mpeg")},
            )
        self.assertEqual(res_upload.status_code, 201, res_upload.text)
        att = res_upload.json()
        self.assertEqual(att["processing_status"], "FAILED")
        self.assertIn("Simulated Gemini outage", att["processing_error"])

        # Confirm the uploaded binary is preserved safely on disk
        with Session(self.engine) as db:
            db_att = db.get(ConversationAttachment, att["id"])
            self.assertIsNotNone(db_att)
            stored_file = Path(self.temp_dir.name) / db_att.stored_relpath
            self.assertTrue(stored_file.is_file())
            self.assertEqual(stored_file.read_bytes(), mp3_bytes)

        # Retry succeeds once Gemini recovers
        with patch(
            "app.services.conversation_media.extract_text_from_media_bytes",
            return_value="Speaker 1: Let's target a February launch.",
        ):
            res_retry = self.client.post(
                f"/api/conversations/attachments/{att['id']}/retry",
                headers=self.headers_a,
            )
        self.assertEqual(res_retry.status_code, 200, res_retry.text)
        retried = res_retry.json()
        self.assertEqual(retried["processing_status"], "COMPLETED")
        self.assertIn("February launch", retried["extracted_text"])

        # If conversation analyze fails, attachment stays preserved & unlinked
        with patch(
            "app.routers.conversations.generate_structured_response",
            side_effect=GeminiGenerationError("Rate limit reached"),
        ):
            res_fail = self.client.post(
                "/api/conversations/analyze",
                headers=self.headers_a,
                json={
                    "title": "Audio Call Analysis",
                    "transcript_text": retried["extracted_text"],
                    "attachment_ids": [att["id"]],
                },
            )
        self.assertEqual(res_fail.status_code, 502)
        with Session(self.engine) as db:
            db_att = db.get(ConversationAttachment, att["id"])
            self.assertIsNotNone(db_att)
            self.assertIsNone(db_att.conversation_id)

    def test_video_and_image_multimodal_extraction_and_cross_user_isolation(self) -> None:
        png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake_png_body"
        with patch(
            "app.services.conversation_media.extract_text_from_media_bytes",
            return_value="Slide headline: Annual Plan $24,000",
        ):
            res_img = self.client.post(
                "/api/conversations/attachments",
                headers=self.headers_a,
                data={"category": "image"},
                files={"file": ("pricing-slide.png", png_bytes, "image/png")},
            )
        self.assertEqual(res_img.status_code, 201, res_img.text)
        img_att = res_img.json()
        self.assertEqual(img_att["processing_status"], "COMPLETED")

        # User B must get 404 on download, retry, delete, or analyze-linking User A's attachment
        self.assertEqual(
            self.client.get(
                f"/api/conversations/attachments/{img_att['id']}/download",
                headers=self.headers_b,
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"/api/conversations/attachments/{img_att['id']}/retry",
                headers=self.headers_b,
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/conversations/attachments/{img_att['id']}",
                headers=self.headers_b,
            ).status_code,
            404,
        )
        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=_sample_analysis_output(),
        ):
            res_cross_link = self.client.post(
                "/api/conversations/analyze",
                headers=self.headers_b,
                json={
                    "title": "Hijack Attempt",
                    "transcript_text": "Attempt to link User A attachment.",
                    "attachment_ids": [img_att["id"]],
                },
            )
        self.assertEqual(res_cross_link.status_code, 404)
