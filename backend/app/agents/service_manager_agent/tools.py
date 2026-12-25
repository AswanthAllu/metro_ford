"""Controlled backend tools for the Service Manager AI Agent."""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Inspection, InventoryStock, Part, ServiceOrder, User


class ServiceManagerTools:
    """PostgreSQL-backed inspection, parts availability, and technician lookup tools."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_latest_inspection(self, service_order_id: str) -> dict[str, Any] | None:
        sr_uuid = UUID(service_order_id)
        insp = self._session.scalar(
            select(Inspection)
            .where(Inspection.service_order_id == sr_uuid)
            .order_by(Inspection.recorded_at.desc())
        )
        if insp is None:
            return None
        return {
            "id": str(insp.id),
            "service_order_id": str(insp.service_order_id),
            "physical_findings": insp.findings or "",
            "diagnostic_observations": insp.observations or "",
            "repair_category_id": insp.repair_category_id or "engine_mechanical",
            "estimated_days": insp.estimated_days or 1,
            "recommended_part_ids": list(insp.recommended_part_ids or []),
        }

    def get_parts_catalogue_with_stock(self, category: str | None = None) -> dict[str, dict[str, Any]]:
        rows = self._session.execute(
            select(Part, InventoryStock)
            .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        ).all()
        catalogue: dict[str, dict[str, Any]] = {}
        for part, stock in rows:
            if category and part.category and part.category != category:
                continue
            on_hand = int(stock.on_hand_qty) if stock else 0
            reserved = int(stock.reserved_qty) if stock else 0
            catalogue[str(part.id)] = {
                "id": str(part.id),
                "part_number": part.part_number,
                "name": part.name,
                "category": part.category,
                "unit_price": float(part.unit_price),
                "available_qty": max(0, on_hand - reserved),
            }
        return catalogue

    def list_eligible_technicians(self, required_skill: str) -> list[dict[str, Any]]:
        techs = self._session.scalars(
            select(User).where(User.role == "TECHNICIAN", User.is_active.is_(True))
        ).all()
        return [
            {
                "id": str(t.id),
                "name": t.name,
                "role_group": t.role_group,
                "skills": list(t.skills or []),
                "bay_number": t.bay_number,
            }
            for t in techs
            if not t.skills or required_skill in t.skills
        ]

    def get_service_order_summary(self, service_order_id: str) -> dict[str, Any] | None:
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return None
        return {
            "id": str(so.id),
            "service_type": so.service_type,
            "status": so.status,
            "repair_plan_status": so.repair_plan_status,
            "odometer": so.odometer,
            "concern": so.concern or "",
        }
