import os
import unittest
from unittest.mock import patch

from app.models.lead import Lead
from app.schemas.ai import LeadScoringRequest
from app.services.gemini import GeminiConfigurationError, generate_structured_response
from app.services.lead_scoring import calculate_lead_score


class LeadScoringTests(unittest.TestCase):
    def make_lead(
        self,
        *,
        job_title: str | None = None,
        status: str = "NEW",
        notes: str | None = None,
    ) -> Lead:
        return Lead(
            id="test-lead",
            first_name="Taylor",
            last_name="Example",
            email="taylor@example.com",
            phone="+1-202-555-0100",
            company_name="Example Company",
            job_title=job_title,
            status=status,
            notes=notes,
        )

    def test_complete_decision_maker_profile_scores_to_weighted_maximum(self) -> None:
        lead = self.make_lead(
            job_title="VP of Sales",
            status="CONVERTED",
            notes="Verified need documented by the sales team.",
        )
        context = LeadScoringRequest(
            industry="Software",
            company_website="https://example.com",
            company_description="User-provided company profile.",
            company_employee_count=250,
            company_technologies="CRM and analytics platform",
            company_status="Prospect",
            company_business_needs="Explore workflow automation.",
            engagement_context="Prospect asked for a product overview.",
        )

        result = calculate_lead_score(lead, context)

        self.assertEqual(result.score, 100)
        self.assertEqual(result.category, "Hot")
        self.assertEqual(sum(factor.max_score for factor in result.factors), 100)
        self.assertIn("not a conversion probability", result.score_note)

    def test_missing_context_is_reported_without_claiming_activity(self) -> None:
        lead = self.make_lead()

        result = calculate_lead_score(lead, LeadScoringRequest())

        self.assertEqual(result.score, 28)
        self.assertEqual(result.category, "Cold")
        self.assertTrue(result.missing_information)
        self.assertTrue(
            any("engagement history is not inferred" in item
                for item in result.missing_information)
        )

    def test_missing_gemini_key_fails_explicitly_without_fallback_content(self) -> None:
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with self.assertRaisesRegex(
                GeminiConfigurationError,
                "GEMINI_API_KEY",
            ):
                generate_structured_response(
                    "This call must not reach Gemini.",
                    LeadScoringRequest,
                )


if __name__ == "__main__":
    unittest.main()
