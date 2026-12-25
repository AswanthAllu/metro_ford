from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.agents.booking_agent.prompt import BOOKING_AGENT_SYSTEM_PROMPT
from app.agents.booking_agent.tools import BookingAgentTools
from app.agents.config import get_vertex_client, is_vertex_configured
from app.config import Settings

FALLBACK_REPLY = (
    "I have received your inquiry and can help with bookings, "
    "availability checks, and service status."
)


class BookingAgent:
    """Conversational AI Booking Agent backed by Vertex AI and controlled backend tools."""

    AGENT_NAME = "CUSTOMER_ASSISTANT"

    def __init__(self, session: Session, settings: Settings) -> None:
        self._tools = BookingAgentTools(session, settings)
        self._settings = settings

    def _demo_mode_response(self, *, customer_id: str, message_text: str) -> str:
        """Explicit DEMO MODE response grounded strictly in real database queries."""
        today = date.today()
        tomorrow = today + timedelta(days=1)
        try:
            today_cap = self._tools.check_booking_availability(today.isoformat())
            tmrw_cap = self._tools.check_booking_availability(tomorrow.isoformat())
            parts = self._tools.check_parts_availability()
            in_stock_count = sum(1 for p in parts if p.get("in_stock"))
            vehicles = self._tools.get_customer_vehicles(customer_id)
            return (
                f"[DEMO MODE – Vertex AI not configured] "
                f"Live database check: you have {len(vehicles)} registered vehicle(s) and "
                f"{in_stock_count}/{len(parts)} warehouse parts in stock. "
                f"Capacity today ({today.isoformat()}): {today_cap['general_service_available']}/{today_cap['general_service_limit']} General Service, "
                f"{today_cap['repair_available']}/{today_cap['repair_limit']} Repair. "
                f"Tomorrow ({tomorrow.isoformat()}): {tmrw_cap['general_service_available']}/{tmrw_cap['general_service_limit']} General Service, "
                f"{tmrw_cap['repair_available']}/{tmrw_cap['repair_limit']} Repair. "
                f"To confirm a booking, please submit the booking form so the backend reserves your slot."
            )
        except Exception:
            return f"[DEMO MODE – Vertex AI not configured] {FALLBACK_REPLY}"

    def respond(self, *, customer_id: str, message_text: str) -> str:
        """Generate a response using Vertex AI (Gemini) with tools, or explicit DEMO MODE."""
        if not is_vertex_configured(self._settings):
            return self._demo_mode_response(customer_id=customer_id, message_text=message_text)

        try:
            from google.genai import types

            client = get_vertex_client(
                self._settings.vertex_project_id,
                self._settings.vertex_location,
            )
            tool_fns = [
                self._tools.check_booking_availability,
                self._tools.get_alternative_dates,
                self._tools.check_parts_availability,
                self._tools.get_customer_vehicles,
                self._tools.get_customer_bookings,
                self._tools.get_service_categories,
                self._tools.create_booking,
            ]
            response = client.models.generate_content(
                model=self._settings.vertex_model,
                contents=f"Authenticated customer_id: {customer_id}\nCustomer message: {message_text}",
                config=types.GenerateContentConfig(
                    system_instruction=BOOKING_AGENT_SYSTEM_PROMPT,
                    tools=tool_fns,
                    temperature=0.3,
                    max_output_tokens=300,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            return response.text or FALLBACK_REPLY
        except Exception as exc:
            return f"[Vertex AI error: {type(exc).__name__}] {self._demo_mode_response(customer_id=customer_id, message_text=message_text)}"
