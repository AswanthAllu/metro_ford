"""Service Manager AI Agent for inspection analysis and repair plan proposals."""

import logging
from typing import Any

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.agents.config import get_vertex_client, is_vertex_configured, make_genai_tools
from app.agents.service_manager_agent.prompt import SERVICE_MANAGER_SYSTEM_PROMPT
from app.agents.service_manager_agent.tools import ServiceManagerTools
from app.config import Settings
from app.services.inspection_service import build_ai_repair_recommendation


class ServiceManagerAgent:
    """Analyzes workshop inspections and produces repair plan proposals for manager approval."""

    AGENT_NAME = "REPAIR_ANALYSIS_AGENT"

    def __init__(self, session: Session, settings: Settings) -> None:
        self._tools = ServiceManagerTools(session)
        self._settings = settings

    def analyze_inspection(self, *, service_order_id: str, vehicle_label: str = "Ford Vehicle") -> dict[str, Any] | None:
        inspection = self._tools.get_latest_inspection(service_order_id)
        if inspection is None:
            return None

        parts_catalogue = self._tools.get_parts_catalogue_with_stock()
        proposal = build_ai_repair_recommendation(
            inspection,
            vehicle_label,
            parts_catalogue,
        )

        if is_vertex_configured(self._settings):
            try:
                from google.genai import types

                client = get_vertex_client(
                    self._settings.vertex_project_id,
                    self._settings.vertex_location,
                )
                response = client.models.generate_content(
                    model=self._settings.vertex_model,
                    contents=(
                        f"Vehicle: {vehicle_label}\n"
                        f"Inspection: {inspection}\n"
                        f"Recommended checks and causes summary:"
                    ),
                    config=types.GenerateContentConfig(
                        system_instruction=SERVICE_MANAGER_SYSTEM_PROMPT,
                        tools=make_genai_tools([
                            self._tools.get_latest_inspection,
                            self._tools.get_parts_catalogue_with_stock,
                            self._tools.list_eligible_technicians,
                            self._tools.get_service_order_summary,
                        ]),
                        temperature=0.2,
                        max_output_tokens=250,
                        thinking_config=types.ThinkingConfig(thinking_budget=0),
                    ),
                )
                if response.text:
                    proposal["aiNarrative"] = response.text
                proposal["mode"] = "VERTEX_AI"
            except Exception:
                logger.exception("Vertex AI ServiceManagerAgent.analyze_inspection failed")
                proposal["mode"] = "DEMO_MODE"
        else:
            proposal["mode"] = "DEMO_MODE"

        return proposal
