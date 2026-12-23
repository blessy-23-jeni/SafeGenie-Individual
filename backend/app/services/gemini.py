import json
import os
import time
from pathlib import Path
from typing import Any, TypeVar

from dotenv import load_dotenv
from google.genai import Client, errors, types
from pydantic import BaseModel, ValidationError

load_dotenv()

ResponseModel = TypeVar("ResponseModel", bound=BaseModel)

DEFAULT_MODELS = [
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
]


class GeminiConfigurationError(Exception):
    pass


class GeminiGenerationError(Exception):
    pass


def _api_error_message(status_code: int | None) -> str:
    if status_code in (401, 403):
        return "Gemini rejected the configured credentials or permissions."
    if status_code == 404:
        return (
            "The configured Gemini model is unavailable. Check GEMINI_MODEL "
            "in the backend environment."
        )
    if status_code == 429:
        return "Gemini rate limit or quota was reached. Try again later."
    if status_code is not None and status_code >= 500:
        return "Gemini is temporarily unavailable. Try again later."
    return "Gemini could not generate a response. Check model availability and try again."


def _candidate_models() -> list[str]:
    configured_model = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite").strip()
    candidate_models = [configured_model] if configured_model else []
    for model_name in DEFAULT_MODELS:
        if model_name not in candidate_models:
            candidate_models.append(model_name)
    return candidate_models


def _require_api_key() -> str:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise GeminiConfigurationError(
            "Gemini is not configured. Set GEMINI_API_KEY in backend/.env."
        )
    return api_key


def _run_generate_content(
    client: Client,
    contents: Any,
    config: types.GenerateContentConfig | None = None,
) -> str:
    last_error: Exception | None = None
    response = None

    for model in _candidate_models():
        try:
            response = client.models.generate_content(
                model=model,
                contents=contents,
                config=config,
            )
            if response and response.text:
                break
        except errors.APIError as error:
            last_error = error
            if error.code in (401, 403):
                raise GeminiGenerationError(_api_error_message(error.code)) from error
            continue
        except Exception as error:
            last_error = error
            continue

    if response is None or not response.text:
        if isinstance(last_error, errors.APIError):
            raise GeminiGenerationError(_api_error_message(last_error.code)) from last_error
        if last_error:
            raise GeminiGenerationError(str(last_error)) from last_error
        raise GeminiGenerationError("Gemini returned an empty response.")

    return response.text.strip()


def generate_structured_response(
    prompt: str,
    response_model: type[ResponseModel],
) -> ResponseModel:
    api_key = _require_api_key()

    with Client(api_key=api_key) as client:
        raw_text = _run_generate_content(
            client,
            prompt,
            types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=response_model,
            ),
        )

    if raw_text.startswith("```"):
        lines = raw_text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        raw_text = "\n".join(lines).strip()

    try:
        return response_model.model_validate_json(raw_text)
    except (ValidationError, json.JSONDecodeError) as error:
        raise GeminiGenerationError(
            "Gemini returned data that did not match the required response format."
        ) from error


def extract_text_from_media_bytes(
    prompt: str,
    data: bytes,
    mime_type: str,
) -> str:
    """Send inline media/document bytes with a text prompt to Gemini and return extracted text."""
    api_key = _require_api_key()
    part = types.Part.from_bytes(data=data, mime_type=mime_type)
    with Client(api_key=api_key) as client:
        return _run_generate_content(client, [part, prompt])


def extract_text_from_media_file(
    prompt: str,
    file_path: str | Path,
    mime_type: str,
    display_name: str,
    poll_timeout_seconds: float = 90.0,
) -> str:
    """Upload a larger media file to Gemini Files API, run extraction, and clean up remotely."""
    api_key = _require_api_key()
    uploaded_name: str | None = None

    with Client(api_key=api_key) as client:
        try:
            uploaded = client.files.upload(
                file=str(file_path),
                config=types.UploadFileConfig(
                    mime_type=mime_type,
                    display_name=display_name[:120] or "conversation-attachment",
                ),
            )
            uploaded_name = getattr(uploaded, "name", None)
            deadline = time.monotonic() + poll_timeout_seconds
            while uploaded_name:
                state_obj = getattr(uploaded, "state", None)
                state_str = str(getattr(state_obj, "name", state_obj or "")).upper()
                if state_str in ("", "ACTIVE"):
                    break
                if state_str == "FAILED":
                    raise GeminiGenerationError(
                        "Gemini could not process the uploaded media file."
                    )
                if time.monotonic() >= deadline:
                    raise GeminiGenerationError(
                        "Timed out while waiting for Gemini to process the uploaded media file."
                    )
                time.sleep(1.5)
                uploaded = client.files.get(name=uploaded_name)

            return _run_generate_content(client, [uploaded, prompt])
        finally:
            if uploaded_name:
                try:
                    client.files.delete(name=uploaded_name)
                except Exception:
                    pass

