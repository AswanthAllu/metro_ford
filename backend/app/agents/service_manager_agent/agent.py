"""Service Manager AI Agent for inspection analysis and repair plan proposals."""

import json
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

    def analyze_inspection(
        self, *, service_order_id: str, vehicle_label: str = "Ford Vehicle"
    ) -> dict[str, Any] | None:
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
                so_summary = self._tools.get_service_order_summary(service_order_id)
                techs = self._tools.get_repair_capacity_and_workload().get("technician_workload", [])
                parts_brief = [
                    {
                        "id": pid,
                        "part_number": p["part_number"],
                        "name": p["name"],
                        "category": p["category"],
                        "unit_price": p["unit_price"],
                        "available_qty": p.get("available_qty", 0),
                    }
                    for pid, p in parts_catalogue.items()
                ]
                prompt_text = (
                    f"Analyze this Ford workshop inspection and return ONLY valid JSON.\n"
                    f"Vehicle: {vehicle_label}\n"
                    f"Service Order: {json.dumps(so_summary, default=str)}\n"
                    f"Inspection: {json.dumps(inspection, default=str)}\n"
                    f"Warehouse Parts Catalogue: {json.dumps(parts_brief)}\n"
                    f"Technicians: {json.dumps(techs)}\n\n"
                    "Required JSON schema:\n"
                    "{\n"
                    '  "confirmedObservations": ["..."],\n'
                    '  "suspectedFaults": ["..."],\n'
                    '  "possibleCauses": ["..."],\n'
                    '  "missingDiagnosticInfo": ["..."],\n'
                    '  "recommendedFurtherChecks": ["..."],\n'
                    '  "proposedRepairActions": [\n'
                    "    {\n"
                    '      "description": "specific repair task",\n'
                    '      "requiredSkills": ["brakes" | "ac_cooling" | "suspension_steering" | "engine_mechanical" | "electrical"],\n'
                    '      "suggestedPartNumbers": ["MFS-BRK-301"],\n'
                    '      "estimatedDurationHours": 2\n'
                    "    }\n"
                    "  ],\n"
                    '  "aiNarrative": "concise multi-day sequencing & technician recommendation (1 specialist per vehicle per day)"\n'
                    "}\n"
                    "Rules: Only use part numbers from Warehouse Parts Catalogue (never invent part numbers). "
                    "Separate confirmed findings from unconfirmed suspected faults. Include every affected repair category separately. "
                    "A single-category repair must be scheduled for 1 day only; only multi-category repairs span multiple days."
                )
                response = client.models.generate_content(
                    model=self._settings.vertex_model,
                    contents=prompt_text,
                    config=types.GenerateContentConfig(
                        system_instruction=SERVICE_MANAGER_SYSTEM_PROMPT,
                        response_mime_type="application/json",
                        temperature=0.2,
                        max_output_tokens=900,
                        thinking_config=types.ThinkingConfig(thinking_budget=0),
                    ),
                )
                raw = (response.text or "").strip()
                if raw:
                    parsed = json.loads(raw)
                    by_part_no = {
                        str(p["part_number"]).upper(): pid
                        for pid, p in parts_catalogue.items()
                    }
                    for key in (
                        "confirmedObservations",
                        "suspectedFaults",
                        "possibleCauses",
                        "missingDiagnosticInfo",
                        "recommendedFurtherChecks",
                    ):
                        if isinstance(parsed.get(key), list) and parsed[key]:
                            proposal[key] = [str(x) for x in parsed[key]]

                    actions = parsed.get("proposedRepairActions")
                    if isinstance(actions, list) and actions:
                        normalized_actions: list[dict[str, Any]] = []
                        all_part_ids: set[str] = set()
                        total_hours = 0.0
                        for act in actions:
                            if not isinstance(act, dict):
                                continue
                            part_nums = act.get("suggestedPartNumbers") or []
                            matched_pids = [
                                by_part_no[str(pn).upper()]
                                for pn in part_nums
                                if str(pn).upper() in by_part_no
                            ]
                            all_part_ids.update(matched_pids)
                            hrs = float(act.get("estimatedDurationHours") or 2)
                            total_hours += max(0.5, hrs)
                            normalized_actions.append(
                                {
                                    "description": str(act.get("description") or "Inspect and repair"),
                                    "requiredSkills": list(act.get("requiredSkills") or ["engine_mechanical"]),
                                    "suggestedPartIds": matched_pids,
                                    "estimatedDurationHours": hrs,
                                }
                            )
                        if normalized_actions:
                            proposal["proposedRepairActions"] = normalized_actions
                            distinct_skills = {
                                str(s)
                                for act in normalized_actions
                                for s in (act.get("requiredSkills") or [])
                            }
                            proposal["estimatedDays"] = (
                                1 if len(distinct_skills) <= 1 else min(3, len(distinct_skills))
                            )
                            parts_total = sum(
                                float(parts_catalogue[pid]["unit_price"])
                                for pid in all_part_ids
                                if pid in parts_catalogue
                            )
                            labour_total = round(total_hours * 900.0, 2)
                            proposal["estimatedCost"] = {
                                "partsTotal": parts_total,
                                "labourTotal": labour_total,
                                "estimatedTotal": parts_total + labour_total,
                                "pricingSource": "BACKEND_CATALOGUE",
                            }
                    if parsed.get("aiNarrative"):
                        proposal["aiNarrative"] = str(parsed["aiNarrative"])
                proposal["mode"] = "VERTEX_AI"
            except Exception:
                logger.exception("Vertex AI ServiceManagerAgent.analyze_inspection failed")
                proposal["mode"] = "DEMO_MODE"
        else:
            proposal["mode"] = "DEMO_MODE"

        return proposal

    def respond(
        self,
        *,
        message_text: str,
        history: list[dict[str, str]] | None = None,
        service_order_id: str | None = None,
        manager_user_id: str | None = None,
    ) -> str:
        """Conversational Service Manager AI for follow-up diagnostics, work distribution, and parts reservation."""
        active_orders = self._tools.get_active_service_orders()
        workload = self._tools.get_repair_capacity_and_workload()
        parts = self._tools.get_parts_catalogue_with_stock()

        if not is_vertex_configured(self._settings):
            return (
                f"[DEMO MODE – Vertex AI not configured] Active service orders: {len(active_orders)}. "
                f"Repair capacity today: {workload.get('repair_slots_available', 0)}/{workload.get('repair_daily_limit', 5)} slots free. "
                f"Parts loaded: {len(parts)} SKUs."
            )

        try:
            from google.genai import types

            client = get_vertex_client(
                self._settings.vertex_project_id,
                self._settings.vertex_location,
            )
            tool_fns = make_genai_tools([
                self._tools.get_active_service_orders,
                self._tools.get_repair_capacity_and_workload,
                self._tools.get_alternative_repair_dates,
                self._tools.get_service_order_summary,
                self._tools.get_latest_inspection,
                self._tools.get_parts_catalogue_with_stock,
                self._tools.list_eligible_technicians,
                self._tools.create_or_update_repair_proposal,
                self._tools.approve_or_reject_repair_plan,
                self._tools.assign_repair_task,
                self._tools.update_repair_task_status,
                self._tools.reserve_parts_for_order,
                self._tools.release_unused_parts_for_order,
                self._tools.record_or_update_inspection,
            ])

            selected_summary = (
                self._tools.get_service_order_summary(service_order_id)
                if service_order_id
                else None
            )
            selected_insp = (
                self._tools.get_latest_inspection(service_order_id)
                if service_order_id
                else None
            )
            context_lines = [
                f"Manager user_id: {manager_user_id or 'N/A'}",
                f"Active checked-in/in-progress service orders: {json.dumps(active_orders, default=str)}",
                f"Repair capacity & technician workload: {json.dumps(workload, default=str)}",
                f"Warehouse parts stock: {json.dumps(list(parts.values()), default=str)}",
            ]
            if selected_summary:
                context_lines.append(f"Currently selected Service Order: {json.dumps(selected_summary, default=str)}")
            if selected_insp:
                context_lines.append(f"Latest inspection for selected order: {json.dumps(selected_insp, default=str)}")

            contents: list[Any] = [
                types.Content(
                    role="user",
                    parts=[types.Part.from_text(text="[BACKEND CONTEXT]\n" + "\n".join(context_lines))],
                ),
                types.Content(
                    role="model",
                    parts=[types.Part.from_text(text="Understood. I will help analyze diagnostics, recommend further checks if needed, distribute work across checked-in vehicles, and manage parts reservations.")],
                ),
            ]
            for msg in (history or [])[-12:]:
                txt = str(msg.get("content") or "").strip()
                if not txt:
                    continue
                role = "model" if str(msg.get("role", "")).lower() in ("assistant", "ai", "model") else "user"
                contents.append(types.Content(role=role, parts=[types.Part.from_text(text=txt)]))
            contents.append(types.Content(role="user", parts=[types.Part.from_text(text=message_text)]))

            chat_prompt = (
                SERVICE_MANAGER_SYSTEM_PROMPT
                + "\n\nINTERACTIVE WORKSHOP ADVISOR RULES:\n"
                "- Speak naturally like a senior Service Manager advisor.\n"
                "- If initial inspection lacks diagnostic readings (e.g., AC pressures, OBD codes, alignment specs), recommend what further inspection is needed and analyze new findings as the manager feeds them.\n"
                "- Suggest repair duration: 1 working day for a single-category repair; multi-day (1 specialist per vehicle per day) for multi-category repairs.\n"
                "- When recommending technician assignments, balance across ALL active checked-in vehicles so every checked-in vehicle can start repair today without violating 1-tech-per-vehicle-per-day or 1-vehicle-per-tech-per-day.\n"
                "- Use `record_or_update_inspection` when the manager provides new physical or diagnostic findings so they are saved to the database.\n"
                "- Use `reserve_parts_for_order` when asked/approved to hold spare parts, and `release_unused_parts_for_order` to free unused reserved parts back to stock.\n"
                "- Never expose raw internal UUIDs in your reply; always use human-readable identifiers (technician name, Bay number, EMP-..., TASK-..., BK-..., part numbers).\n"
                "- Never assign technicians or approve plans without explicit Service Manager confirmation.\n"
            )
            response = client.models.generate_content(
                model=self._settings.vertex_model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=chat_prompt,
                    tools=tool_fns,
                    temperature=0.3,
                    max_output_tokens=900,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            return response.text or "I reviewed the active workshop state. How would you like to proceed?"
        except Exception as exc:
            logger.exception("Vertex AI ServiceManagerAgent.respond failed")
            return f"[Vertex AI error: {type(exc).__name__}: {exc}] Active orders: {len(active_orders)}."
