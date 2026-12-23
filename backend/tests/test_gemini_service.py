import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from google.genai import errors
from pydantic import BaseModel

from app.schemas.ai import LeadInsightContent
from app.services.gemini import (
    GeminiConfigurationError,
    GeminiGenerationError,
    generate_structured_response,
)


class GeneratedAnswer(BaseModel):
    answer: str


class GeminiServiceTests(unittest.TestCase):
    def test_missing_key_fails_before_client_creation(self) -> None:
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}), patch(
            "app.services.gemini.Client"
        ) as client_factory:
            with self.assertRaises(GeminiConfigurationError):
                generate_structured_response("prompt", GeneratedAnswer)

        client_factory.assert_not_called()

    def test_uses_sdk_structured_output_and_closes_client(self) -> None:
        sdk_client = MagicMock()
        sdk_client.__enter__.return_value = sdk_client
        sdk_client.models.generate_content.return_value = SimpleNamespace(
            text='{"answer":"grounded result"}'
        )

        with (
            patch.dict(
                os.environ,
                {"GEMINI_API_KEY": "test-only-key", "GEMINI_MODEL": "test-model"},
            ),
            patch("app.services.gemini.Client", return_value=sdk_client) as factory,
        ):
            result = generate_structured_response("prompt", GeneratedAnswer)

        self.assertEqual(result.answer, "grounded result")
        factory.assert_called_once_with(api_key="test-only-key")
        call = sdk_client.models.generate_content.call_args
        self.assertEqual(call.kwargs["model"], "test-model")
        self.assertEqual(call.kwargs["contents"], "prompt")
        self.assertEqual(call.kwargs["config"].response_mime_type, "application/json")
        self.assertIs(call.kwargs["config"].response_schema, GeneratedAnswer)
        sdk_client.__exit__.assert_called_once()

    def test_uses_supported_default_model_when_no_override_is_configured(self) -> None:
        sdk_client = MagicMock()
        sdk_client.__enter__.return_value = sdk_client
        sdk_client.models.generate_content.return_value = SimpleNamespace(
            text='{"answer":"grounded result"}'
        )
        with (
            patch.dict(
                os.environ,
                {"GEMINI_API_KEY": "test-only-key"},
                clear=True,
            ),
            patch("app.services.gemini.Client", return_value=sdk_client),
        ):
            generate_structured_response("prompt", GeneratedAnswer)

        self.assertEqual(
            sdk_client.models.generate_content.call_args.kwargs["model"],
            "gemini-3.5-flash-lite",
        )

    def test_api_errors_are_sanitized(self) -> None:
        sdk_client = MagicMock()
        sdk_client.__enter__.return_value = sdk_client
        sdk_client.models.generate_content.side_effect = errors.APIError(
            429,
            {"error": {"message": "request included test-only-key"}},
        )

        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-only-key"}),
            patch("app.services.gemini.Client", return_value=sdk_client),
        ):
            with self.assertRaises(GeminiGenerationError) as raised:
                generate_structured_response("prompt", GeneratedAnswer)

        self.assertNotIn("test-only-key", str(raised.exception))

    def test_api_errors_explain_common_configuration_and_quota_failures(self) -> None:
        expected_messages = {
            401: "credentials or permissions",
            404: "model is unavailable",
            429: "quota was reached",
            503: "temporarily unavailable",
        }
        for status_code, expected_message in expected_messages.items():
            with self.subTest(status_code=status_code):
                sdk_client = MagicMock()
                sdk_client.__enter__.return_value = sdk_client
                sdk_client.models.generate_content.side_effect = errors.APIError(
                    status_code,
                    {"error": {"message": "provider details must stay private"}},
                )
                with (
                    patch.dict(os.environ, {"GEMINI_API_KEY": "test-only-key"}),
                    patch("app.services.gemini.Client", return_value=sdk_client),
                ):
                    with self.assertRaises(GeminiGenerationError) as raised:
                        generate_structured_response("prompt", GeneratedAnswer)
                self.assertIn(expected_message, str(raised.exception))
                self.assertNotIn("provider details", str(raised.exception))

    def test_invalid_json_and_schema_are_reported(self) -> None:
        sdk_client = MagicMock()
        sdk_client.__enter__.return_value = sdk_client

        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-only-key"}),
            patch("app.services.gemini.Client", return_value=sdk_client),
        ):
            for content in ("not json", '{"unexpected":"field"}'):
                with self.subTest(content=content):
                    sdk_client.models.generate_content.return_value = SimpleNamespace(
                        text=content
                    )
                    with self.assertRaises(GeminiGenerationError):
                        generate_structured_response("prompt", GeneratedAnswer)

    def test_legacy_lead_insights_remain_readable(self) -> None:
        legacy = {
            "summary": "Legacy summary.",
            "potential_business_needs": ["Validate the documented need."],
            "qualification_insights": ["Confirm decision responsibilities."],
            "possible_challenges": ["Timing is unknown."],
            "suggested_approach": "Ask a discovery question.",
            "recommended_next_action": "Confirm current priorities.",
        }

        insight = LeadInsightContent.model_validate(legacy)

        self.assertEqual(
            insight.potential_sales_opportunities,
            legacy["potential_business_needs"],
        )


if __name__ == "__main__":
    unittest.main()
