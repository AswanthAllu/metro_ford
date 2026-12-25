from datetime import date, datetime, timedelta
import logging
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.agents.booking_agent.prompt import BOOKING_AGENT_SYSTEM_PROMPT
from app.agents.booking_agent.tools import BookingAgentTools
from app.agents.config import get_vertex_client, is_vertex_configured, make_genai_tools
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

    def _build_grounded_context(self, *, customer_id: str) -> str:
        """Load lightweight, non-sensitive live context for the authenticated customer."""
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        min_date = today + timedelta(days=3)
        max_date = today + timedelta(days=15)
        lines = [
            (
                f"Today (Asia/Kolkata): {today.isoformat()} "
                f"(permitted booking window: {min_date.isoformat()} through {max_date.isoformat()})"
            ),
            f"Authenticated customer_id: {customer_id}",
        ]
        try:
            cust = self._tools.get_authenticated_customer(customer_id)
            if cust:
                lines.append(f"Customer name: {cust.get('name')}")
            vehicles = self._tools.get_customer_vehicles(customer_id)
            if vehicles:
                veh_list = ", ".join(
                    f"{v.get('model_name') or 'Ford'} [{v.get('fuel_type') or 'N/A'}] - {v.get('registration_number')} "
                    f"(id={v.get('id')}, model_id={v.get('vehicle_model_id')})"
                    for v in vehicles
                )
                lines.append(f"Registered vehicles: {veh_list}")
            else:
                lines.append("Registered vehicles: none yet (use get_vehicle_models + register_customer_vehicle if customer wants to add one)")
            bookings = self._tools.get_customer_bookings(customer_id)
            if bookings:
                lines.append(f"Existing bookings count: {len(bookings)}")
            cats = self._tools.get_service_categories()
            if cats:
                cat_list = ", ".join(f"{c['name']} [{c['category']}] (id={c['id']})" for c in cats)
                lines.append(f"Service types: {cat_list}")
        except Exception:
            pass
        return "\n".join(lines)

    def _demo_mode_response(
        self,
        *,
        customer_id: str,
        message_text: str,
        history: list[dict[str, str]] | None = None,
    ) -> str:
        """Context-aware DEMO MODE response grounded strictly in real database queries."""
        today = date.today()
        tomorrow = today + timedelta(days=1)
        try:
            today_cap = self._tools.check_booking_availability(today.isoformat())
            tmrw_cap = self._tools.check_booking_availability(tomorrow.isoformat())
            parts = self._tools.check_parts_availability()
            in_stock_count = sum(1 for p in parts if p.get("in_stock"))
            vehicles = self._tools.get_customer_vehicles(customer_id)
            bookings = self._tools.get_customer_bookings(customer_id)

            combined_text = " ".join(
                [*(m.get("content", "") for m in (history or [])), message_text]
            ).lower()

            follow_up = ""
            if any(k in combined_text for k in ("book", "service", "repair", "oil", "brake", "ac", "noise", "schedule")):
                if not vehicles:
                    models = self._tools.get_vehicle_models()
                    model_names = ", ".join(m["model_name"] for m in models[:5])
                    follow_up = (
                        f" Which Ford model would you like to book ({model_names})?"
                    )
                elif not any(d in combined_text for d in ("today", "tomorrow", today.isoformat(), tomorrow.isoformat())):
                    follow_up = (
                        f" Which vehicle ({vehicles[0]['registration_number']}) and date "
                        f"({today.isoformat()}–{(today + timedelta(days=self._settings.booking_window_days)).isoformat()}) would you prefer?"
                    )
                elif not any(k in combined_text for k in ("general", "repair", "both", "oil", "brake", "ac", "engine", "electrical")):
                    follow_up = " Is this for routine General Service or a specific Repair inspection?"
                else:
                    follow_up = " Would you like me to confirm the booking details, or submit via the booking form?"

            return (
                f"[DEMO MODE – Vertex AI not configured] "
                f"Live database check: you have {len(vehicles)} registered vehicle(s), "
                f"{len(bookings)} booking(s), and {in_stock_count}/{len(parts)} warehouse parts in stock. "
                f"Capacity today ({today.isoformat()}): {today_cap['general_service_available']}/{today_cap['general_service_limit']} General Service, "
                f"{today_cap['repair_available']}/{today_cap['repair_limit']} Repair. "
                f"Tomorrow ({tomorrow.isoformat()}): {tmrw_cap['general_service_available']}/{tmrw_cap['general_service_limit']} General Service, "
                f"{tmrw_cap['repair_available']}/{tmrw_cap['repair_limit']} Repair."
                f"{follow_up}"
            )
        except Exception:
            return f"[DEMO MODE – Vertex AI not configured] {FALLBACK_REPLY}"

    def respond(
        self,
        *,
        customer_id: str,
        message_text: str,
        history: list[dict[str, str]] | None = None,
        context_hint: dict[str, Any] | None = None,
    ) -> str:
        """Generate a multi-turn, context-aware response using Vertex AI (Gemini) with tools, or DEMO MODE."""
        if not is_vertex_configured(self._settings):
            return self._demo_mode_response(
                customer_id=customer_id,
                message_text=message_text,
                history=history,
            )

        try:
            from google.genai import types

            client = get_vertex_client(
                self._settings.vertex_project_id,
                self._settings.vertex_location,
            )
            tool_fns = make_genai_tools([
                self._tools.get_authenticated_customer,
                self._tools.get_vehicle_models,
                self._tools.get_customer_vehicles,
                self._tools.get_vehicle_details,
                self._tools.register_customer_vehicle,
                self._tools.get_service_categories,
                self._tools.check_booking_availability,
                self._tools.get_alternative_dates,
                self._tools.check_parts_availability,
                self._tools.get_customer_bookings,
                self._tools.get_booking_details,
                self._tools.get_vehicle_service_history,
                self._tools.get_service_record_details,
                self._tools.create_booking,
            ])

            grounded_ctx = self._build_grounded_context(customer_id=customer_id)
            if context_hint:
                grounded_ctx += f"\nPortal context hint: {context_hint}"

            contents: list[Any] = [
                types.Content(
                    role="user",
                    parts=[types.Part.from_text(text=f"[BACKEND CONTEXT]\n{grounded_ctx}")],
                ),
                types.Content(
                    role="model",
                    parts=[types.Part.from_text(text="Understood. I will use this verified context and ask focused follow-up questions if any details are missing.")],
                ),
            ]
            for msg in (history or [])[-12:]:
                text = str(msg.get("content") or "").strip()
                if not text:
                    continue
                role = "model" if str(msg.get("role", "")).lower() in ("assistant", "ai", "model") else "user"
                contents.append(types.Content(role=role, parts=[types.Part.from_text(text=text)]))

            contents.append(
                types.Content(role="user", parts=[types.Part.from_text(text=message_text)])
            )

            response = client.models.generate_content(
                model=self._settings.vertex_model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=BOOKING_AGENT_SYSTEM_PROMPT,
                    tools=tool_fns,
                    temperature=0.3,
                    max_output_tokens=800,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            return response.text or FALLBACK_REPLY
        except Exception as exc:
            logger.exception("Vertex AI BookingAgent.respond failed")
            return (
                f"[Vertex AI error: {type(exc).__name__}: {exc}] "
                f"{self._demo_mode_response(customer_id=customer_id, message_text=message_text, history=history)}"
            )
