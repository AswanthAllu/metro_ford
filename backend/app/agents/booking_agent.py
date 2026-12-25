from functools import lru_cache
from typing import Any

from sqlalchemy.orm import Session

from app.agents.prompts import BOOKING_AGENT_SYSTEM_PROMPT
from app.agents.tools import BookingAgentTools
from app.config import Settings

FALLBACK_REPLY = (
    "I have received your inquiry and can help with bookings, "
    "availability checks, and service status."
)


@lru_cache(maxsize=4)
def _get_vertex_client(project_id: str, location: str) -> Any:
    """Reuse a single Vertex AI client and HTTP connection pool across requests."""
    from google import genai
    from google.genai import types

    return genai.Client(
        vertexai=True,
        project=project_id,
        location=location,
        http_options=types.HttpOptions(timeout=5000),
    )


class BookingAgent:
    """Conversational AI Booking Agent backed by Vertex AI and controlled backend tools."""

    AGENT_NAME = "CUSTOMER_ASSISTANT"

    def __init__(self, session: Session, settings: Settings) -> None:
        self._tools = BookingAgentTools(session, settings)
        self._settings = settings

    def respond(self, *, customer_id: str, message_text: str) -> str:
        """Generate a low-latency response using Vertex AI (Gemini), with a safe fallback."""
        if not self._settings.vertex_project_id:
            return FALLBACK_REPLY

        try:
            from google.genai import types

            client = _get_vertex_client(
                self._settings.vertex_project_id,
                self._settings.vertex_location,
            )
            response = client.models.generate_content(
                model=self._settings.vertex_model,
                contents=f"Authenticated customer_id: {customer_id}\nCustomer message: {message_text}",
                config=types.GenerateContentConfig(
                    system_instruction=BOOKING_AGENT_SYSTEM_PROMPT,
                    temperature=0.3,
                    max_output_tokens=300,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            return response.text or FALLBACK_REPLY
        except Exception:
            return FALLBACK_REPLY
