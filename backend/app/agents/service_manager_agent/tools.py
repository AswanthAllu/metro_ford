"""Controlled backend tools for the Service Manager AI Agent."""

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db.models import (
    Approval,
    Booking,
    BookingAllocation,
    Customer,
    Inspection,
    InventoryStock,
    Part,
    PartsReservation,
    RepairProposal,
    ServiceOrder,
    ServiceTask,
    ServiceType,
    User,
    Vehicle,
    VehicleModel,
)


class ServiceManagerTools:
    """SQLite/PostgreSQL-backed inspection, booking, parts, and technician lookup tools."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_bookings(
        self, booking_date: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        """Retrieve bookings optionally filtered by YYYY-MM-DD date and/or status."""
        stmt = (
            select(Booking, Customer, Vehicle, VehicleModel, ServiceType)
            .join(Customer, Booking.customer_id == Customer.id)
            .join(Vehicle, Booking.vehicle_id == Vehicle.id)
            .join(VehicleModel, Vehicle.vehicle_model_id == VehicleModel.id)
            .join(ServiceType, Booking.service_type_id == ServiceType.id)
            .order_by(Booking.booking_date.asc())
        )
        if booking_date and booking_date.strip():
            target = date.fromisoformat(booking_date.strip()[:10])
            stmt = stmt.where(
                Booking.booking_date >= datetime.combine(target, time.min),
                Booking.booking_date <= datetime.combine(target, time.max),
            )
        if status and status.strip():
            stmt = stmt.where(Booking.status == status.strip().upper())

        rows = self._session.execute(stmt.limit(50)).all()
        return [
            {
                "id": str(b.id),
                "booking_number": b.booking_number,
                "customer_name": c.name,
                "vehicle_model": m.model_name,
                "registration_number": v.registration_number,
                "service_type": "GENERAL" if st.category == "SERVICE" else "REPAIR",
                "booking_date": b.booking_date.date().isoformat(),
                "status": b.status,
                "concern": b.customer_concern or "",
            }
            for b, c, v, m, st in rows
        ]

    def get_active_service_orders(self) -> list[dict[str, Any]]:
        """Retrieve open/active service orders with vehicle and booking details."""
        rows = self._session.execute(
            select(ServiceOrder, Booking, Vehicle, VehicleModel)
            .join(Booking, ServiceOrder.booking_id == Booking.id)
            .join(Vehicle, Booking.vehicle_id == Vehicle.id)
            .join(VehicleModel, Vehicle.vehicle_model_id == VehicleModel.id)
            .where(ServiceOrder.status != "COMPLETED")
            .order_by(ServiceOrder.check_in_at.asc())
            .limit(30)
        ).all()
        return [
            {
                "service_order_id": str(so.id),
                "booking_number": b.booking_number,
                "vehicle_model": m.model_name,
                "registration_number": v.registration_number,
                "service_type": so.service_type,
                "status": so.status,
                "repair_plan_status": so.repair_plan_status,
                "concern": so.concern or "",
                "reserved_parts_count": int(
                    self._session.scalar(
                        select(func.count(PartsReservation.id)).where(
                            PartsReservation.service_order_id == so.id,
                            PartsReservation.status == "RESERVED",
                        )
                    )
                    or 0
                ),
            }
            for so, b, v, m in rows
        ]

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

    def get_repair_capacity_and_workload(self, target_date: str | None = None) -> dict[str, Any]:
        """Return live repair capacity (max 5/day including extended/carry-forward repairs) and technician workload."""
        day = (
            date.fromisoformat(target_date.strip()[:10])
            if target_date and target_date.strip()
            else datetime.now(ZoneInfo("Asia/Kolkata")).date()
        )
        alloc_booking_ids = set(
            self._session.scalars(
                select(BookingAllocation.booking_id)
                .join(Booking, BookingAllocation.booking_id == Booking.id)
                .where(
                    BookingAllocation.allocation_date == day,
                    Booking.status != "CANCELLED",
                    BookingAllocation.service_category == "REPAIR",
                )
            ).all()
        )
        active_repair_booking_ids = set(
            self._session.scalars(
                select(ServiceOrder.booking_id).where(
                    ServiceOrder.status != "COMPLETED",
                    ServiceOrder.service_type == "REPAIR",
                )
            ).all()
        )
        occupied_repair_count = len(alloc_booking_ids | active_repair_booking_ids)
        repair_limit = 5

        techs = self._session.scalars(
            select(User).where(User.role == "TECHNICIAN", User.is_active.is_(True)).order_by(User.name.asc())
        ).all()
        ist = ZoneInfo("Asia/Kolkata")
        day_start = datetime.combine(day, time.min, tzinfo=ist).astimezone(UTC).replace(tzinfo=None)
        day_end = datetime.combine(day, time.max, tzinfo=ist).astimezone(UTC).replace(tzinfo=None)
        active_or_today_tasks = self._session.scalars(
            select(ServiceTask).where(
                or_(
                    ServiceTask.status.in_(("ASSIGNED", "IN_PROGRESS", "REWORK_REQUIRED")),
                    (
                        (ServiceTask.status == "COMPLETED")
                        & (ServiceTask.completed_at >= day_start)
                        & (ServiceTask.completed_at <= day_end)
                    ),
                )
            )
        ).all()

        workload = []
        free_techs: list[dict[str, Any]] = []
        for t in techs:
            t_tasks = [tk for tk in active_or_today_tasks if tk.assigned_user_id == t.id]
            entry = {
                "id": str(t.id),
                "name": t.name,
                "role_group": t.role_group,
                "skills": list(t.skills or []),
                "bay_number": t.bay_number,
                "open_task_count": len(
                    [tk for tk in t_tasks if tk.status != "COMPLETED"]
                ),
                "busy_today": len(t_tasks) > 0,
                "assigned_service_order_ids": sorted({str(tk.service_order_id) for tk in t_tasks}),
            }
            workload.append(entry)
            if len(t_tasks) == 0:
                free_techs.append(entry)

        repair_slots_remaining = max(0, repair_limit - occupied_repair_count)
        categories = (
            "engine_mechanical",
            "brakes",
            "electrical",
            "ac_cooling",
            "suspension_steering",
        )
        category_availability = {
            cat: min(
                repair_slots_remaining,
                sum(
                    1
                    for ft in free_techs
                    if ft["role_group"] == "REPAIR" and (not ft["skills"] or cat in ft["skills"])
                ),
            )
            for cat in categories
        }

        return {
            "date": day.isoformat(),
            "repair_limit": repair_limit,
            "occupied_repair_vehicles": occupied_repair_count,
            "repair_slots_remaining": repair_slots_remaining,
            "category_availability": category_availability,
            "scheduled_repair_bookings": len(alloc_booking_ids),
            "active_carry_forward_repairs": len(active_repair_booking_ids),
            "technician_workload": workload,
        }

    def get_alternative_repair_dates(
        self,
        start_date: str | None = None,
        required_skill: str | None = None,
        days_ahead: int = 7,
    ) -> list[dict[str, Any]]:
        """Find upcoming dates with available repair capacity (and optional specialist skill availability)."""
        base = (
            date.fromisoformat(start_date.strip()[:10])
            if start_date and start_date.strip()
            else datetime.now(ZoneInfo("Asia/Kolkata")).date()
        )
        results: list[dict[str, Any]] = []
        skill_key = required_skill.strip().lower() if required_skill and required_skill.strip() else None
        for offset in range(0, max(1, min(days_ahead, 15)) + 1):
            candidate = base + timedelta(days=offset)
            cap = self.get_repair_capacity_and_workload(candidate.isoformat())
            if cap["repair_slots_remaining"] <= 0:
                continue
            if skill_key and cap["category_availability"].get(skill_key, 0) <= 0:
                continue
            results.append(
                {
                    "date": cap["date"],
                    "repair_slots_remaining": cap["repair_slots_remaining"],
                    "category_available": (
                        cap["category_availability"].get(skill_key, cap["repair_slots_remaining"])
                        if skill_key
                        else cap["repair_slots_remaining"]
                    ),
                }
            )
        return results

    def check_in_booking(
        self, booking_id: str, odometer: int = 0, concern: str = ""
    ) -> dict[str, Any]:
        """Create a ServiceOrder for a confirmed booking if not yet checked in."""
        b = self._session.get(Booking, UUID(booking_id))
        if b is None:
            return {"ok": False, "error": "Booking not found."}
        if b.status == "CANCELLED":
            return {"ok": False, "error": "Cannot check in a cancelled booking."}
        existing = self._session.scalar(
            select(ServiceOrder).where(ServiceOrder.booking_id == b.id)
        )
        if existing is not None:
            return {
                "ok": True,
                "already_checked_in": True,
                "service_order_id": str(existing.id),
                "status": existing.status,
            }
        st = self._session.get(ServiceType, b.service_type_id)
        stype = "GENERAL" if st and st.category == "SERVICE" else "REPAIR"
        so = ServiceOrder(
            booking_id=b.id,
            odometer=max(0, int(odometer)),
            concern=concern.strip() or b.customer_concern or "",
            service_type=stype,
            status="CHECKED_IN",
            repair_plan_status="PENDING_INSPECTION" if stype == "REPAIR" else "NOT_REQUIRED",
            check_in_at=datetime.now(UTC).replace(tzinfo=None),
        )
        b.status = "CHECKED_IN"
        self._session.add(so)
        self._session.commit()
        self._session.refresh(so)
        return {
            "ok": True,
            "already_checked_in": False,
            "service_order_id": str(so.id),
            "service_type": so.service_type,
            "status": so.status,
        }

    def create_or_update_repair_proposal(
        self,
        service_order_id: str,
        items: list[dict[str, Any]],
        estimated_days: int = 1,
        notes: str = "",
    ) -> dict[str, Any]:
        """Save a new RepairProposal revision in PENDING_APPROVAL state for Service Manager review."""
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}
        existing = self._session.scalars(
            select(RepairProposal).where(RepairProposal.service_order_id == so.id)
        ).all()
        next_rev = max((p.revision_no for p in existing), default=0) + 1
        total = Decimal("0.00")
        for item in items:
            qty = Decimal(str(item.get("qty", 1)))
            cost = Decimal(str(item.get("unit_price", item.get("cost", 0))))
            total += qty * cost
        prop = RepairProposal(
            service_order_id=so.id,
            revision_no=next_rev,
            items=items,
            estimated_total=total,
            manager_status="PENDING_APPROVAL",
            customer_status="PENDING",
            estimated_days=max(1, int(estimated_days)),
            notes=notes.strip() or None,
        )
        so.repair_plan_status = "PENDING_APPROVAL"
        self._session.add(prop)
        self._session.commit()
        self._session.refresh(prop)
        return {
            "ok": True,
            "proposal_id": str(prop.id),
            "revision_no": prop.revision_no,
            "estimated_total": float(prop.estimated_total),
            "manager_status": prop.manager_status,
        }

    def approve_or_reject_repair_plan(
        self,
        service_order_id: str,
        decision: str,
        actor_user_id: str,
        reason: str = "",
    ) -> dict[str, Any]:
        """Approve or reject the latest RepairProposal ONLY after explicit Service Manager authorization."""
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}
        prop = self._session.scalar(
            select(RepairProposal)
            .where(RepairProposal.service_order_id == so.id)
            .order_by(RepairProposal.revision_no.desc())
        )
        if prop is None:
            return {"ok": False, "error": "No repair proposal found for this service order."}
        clean_dec = decision.strip().upper()
        if clean_dec not in ("APPROVE", "APPROVED", "REJECT", "REJECTED"):
            return {"ok": False, "error": "Decision must be APPROVE or REJECT."}
        mapped = "APPROVED" if clean_dec.startswith("APPROV") else "REJECTED"
        prop.manager_status = mapped
        so.repair_plan_status = mapped
        self._session.add(
            Approval(
                service_order_id=so.id,
                proposal_id=prop.id,
                approval_type="PROPOSAL_MANAGER",
                actor_user_id=UUID(actor_user_id),
                decision=mapped,
                reason=reason.strip() or None,
                decided_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
        self._session.commit()
        return {
            "ok": True,
            "proposal_id": str(prop.id),
            "manager_status": prop.manager_status,
            "repair_plan_status": so.repair_plan_status,
        }

    def update_repair_task_status(
        self, task_id: str, status: str, notes: str = ""
    ) -> dict[str, Any]:
        """Update a ServiceTask status (e.g., IN_PROGRESS, BLOCKED, COMPLETED, REWORK_REQUIRED)."""
        task = self._session.get(ServiceTask, UUID(task_id))
        if task is None:
            return {"ok": False, "error": "Task not found."}
        next_status = status.strip().upper()
        allowed = {"ASSIGNED", "IN_PROGRESS", "PENDING_APPROVAL", "COMPLETED", "REWORK_REQUIRED", "BLOCKED"}
        if next_status not in allowed:
            return {"ok": False, "error": f"Unsupported task status: {next_status}"}
        now = datetime.now(UTC).replace(tzinfo=None)
        task.status = next_status
        if next_status == "IN_PROGRESS" and task.started_at is None:
            task.started_at = now
        if next_status == "COMPLETED":
            task.completed_at = now
        if notes.strip():
            if next_status == "REWORK_REQUIRED":
                task.rejection_reason = notes.strip()
            else:
                task.completion_notes = notes.strip()
        self._session.commit()
        return {
            "ok": True,
            "task_id": str(task.id),
            "task_code": task.display_code,
            "status": task.status,
        }

    def assign_repair_task(
        self,
        service_order_id: str,
        technician_user_id: str,
        task_description: str,
        required_skill: str,
        required_part_numbers: list[str] | None = None,
    ) -> dict[str, Any]:
        """Assign a repair task to a qualified technician ONLY after explicit Service Manager approval."""
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}

        tech = self._session.get(User, UUID(technician_user_id))
        if tech is None or tech.role != "TECHNICIAN" or not tech.is_active:
            return {"ok": False, "error": "Active technician not found."}

        skill = required_skill.strip().lower()
        tech_skills = [str(s).lower() for s in (tech.skills or [])]
        if tech_skills and skill not in tech_skills:
            return {
                "ok": False,
                "error": f"{tech.name} does not have required skill '{skill}' (skills: {tech_skills}).",
            }

        if required_part_numbers:
            for pnum in required_part_numbers:
                row = self._session.execute(
                    select(Part, InventoryStock)
                    .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
                    .where(Part.part_number == pnum.strip())
                ).first()
                if row is None:
                    return {"ok": False, "error": f"Required part {pnum} not found in catalog."}
                part, stock = row
                avail = max(0, (stock.on_hand_qty if stock else 0) - (stock.reserved_qty if stock else 0))
                if avail <= 0:
                    return {"ok": False, "error": f"Insufficient available stock for part {part.part_number} ({part.name})."}

        ist = ZoneInfo("Asia/Kolkata")
        today_ist = datetime.now(ist).date()
        day_start = datetime.combine(today_ist, time.min, tzinfo=ist).astimezone(UTC).replace(tzinfo=None)
        day_end = datetime.combine(today_ist, time.max, tzinfo=ist).astimezone(UTC).replace(tzinfo=None)
        open_statuses = ("ASSIGNED", "IN_PROGRESS", "REWORK_REQUIRED")

        other_vehicle_task = self._session.scalar(
            select(ServiceTask).where(
                ServiceTask.assigned_user_id == tech.id,
                ServiceTask.service_order_id != so.id,
                or_(
                    ServiceTask.status.in_(open_statuses),
                    (
                        (ServiceTask.status == "COMPLETED")
                        & (ServiceTask.completed_at >= day_start)
                        & (ServiceTask.completed_at <= day_end)
                    ),
                ),
            )
        )
        if other_vehicle_task is not None:
            return {
                "ok": False,
                "error": f"{tech.name} already worked on or is assigned to another vehicle today (no same-day reassignment).",
            }

        other_tech_task = self._session.scalar(
            select(ServiceTask).where(
                ServiceTask.service_order_id == so.id,
                ServiceTask.assigned_user_id.is_not(None),
                ServiceTask.assigned_user_id != tech.id,
                ServiceTask.status.in_(open_statuses),
            )
        )
        if other_tech_task is not None:
            return {
                "ok": False,
                "error": "This service order already has a different technician assigned today.",
            }

        title = task_description.strip()
        if not title:
            return {"ok": False, "error": "Task description is required."}

        task = ServiceTask(
            service_order_id=so.id,
            description=title,
            task_type=so.service_type,
            required_skill=skill,
            assigned_user_id=tech.id,
            status="ASSIGNED",
            assigned_at=datetime.now(UTC).replace(tzinfo=None),
        )
        so.status = "IN_PROGRESS"
        booking = self._session.get(Booking, so.booking_id)
        if booking is not None:
            booking.status = "IN_PROGRESS"

        self._session.add(task)
        self._session.commit()
        self._session.refresh(task)
        return {
            "ok": True,
            "task_id": str(task.id),
            "task_code": task.display_code,
            "service_order_id": str(so.id),
            "assigned_to": tech.name,
            "required_skill": skill,
            "status": task.status,
        }

    def reserve_parts_for_order(
        self,
        service_order_id: str,
        part_number: str,
        quantity: int = 1,
        reserved_by_user_id: str | None = None,
    ) -> dict[str, Any]:
        """Reserve warehouse stock for a service order by part_number (checking model compatibility)."""
        if quantity <= 0:
            return {"ok": False, "error": "Quantity must be positive."}
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}
        part = self._session.scalar(
            select(Part).where(Part.part_number == part_number.strip().upper())
        )
        if part is None:
            return {"ok": False, "error": f"Part {part_number} not found."}

        booking = self._session.get(Booking, so.booking_id)
        vehicle = self._session.get(Vehicle, booking.vehicle_id) if booking else None
        model = self._session.get(VehicleModel, vehicle.vehicle_model_id) if vehicle else None
        model_code = model.code if model and model.code else None
        compat = [str(c).lower() for c in (part.compatible_models or [])]
        if compat and model_code and model_code.lower() not in compat:
            return {
                "ok": False,
                "error": f"Part {part.part_number} is not compatible with {model_code}.",
            }

        stock = self._session.scalar(
            select(InventoryStock).where(InventoryStock.part_id == part.id)
        )
        available = (stock.on_hand_qty - stock.reserved_qty) if stock else 0
        if stock is None or available < quantity:
            return {
                "ok": False,
                "error": f"Insufficient available stock for {part.part_number} ({available} available, {quantity} requested).",
            }
        stock.reserved_qty += quantity
        res = PartsReservation(
            part_id=part.id,
            service_order_id=so.id,
            quantity=quantity,
            status="RESERVED",
            reserved_by_user_id=UUID(reserved_by_user_id) if reserved_by_user_id else None,
            created_at=datetime.now(UTC).replace(tzinfo=None),
        )
        self._session.add(res)
        self._session.commit()
        self._session.refresh(res)
        return {
            "ok": True,
            "reservation_id": str(res.id),
            "part_number": part.part_number,
            "quantity_reserved": quantity,
            "remaining_available": stock.on_hand_qty - stock.reserved_qty,
        }

    def release_unused_parts_for_order(
        self,
        service_order_id: str,
        part_number: str | None = None,
    ) -> dict[str, Any]:
        """Release RESERVED parts back to available warehouse stock if unused."""
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}
        stmt = select(PartsReservation).where(
            PartsReservation.service_order_id == so.id,
            PartsReservation.status == "RESERVED",
        )
        if part_number and part_number.strip():
            part = self._session.scalar(
                select(Part).where(Part.part_number == part_number.strip().upper())
            )
            if part is None:
                return {"ok": False, "error": f"Part {part_number} not found."}
            stmt = stmt.where(PartsReservation.part_id == part.id)

        rows = self._session.scalars(stmt).all()
        released_items: list[dict[str, Any]] = []
        for res in rows:
            stock = self._session.scalar(
                select(InventoryStock).where(InventoryStock.part_id == res.part_id)
            )
            if stock is not None:
                stock.reserved_qty = max(0, stock.reserved_qty - res.quantity)
            res.status = "RELEASED"
            p = self._session.get(Part, res.part_id)
            released_items.append(
                {
                    "part_number": p.part_number if p else str(res.part_id),
                    "quantity_released": res.quantity,
                }
            )
        self._session.commit()
        return {
            "ok": True,
            "service_order_id": str(so.id),
            "released_count": len(released_items),
            "released_items": released_items,
        }

    def record_or_update_inspection(
        self,
        service_order_id: str,
        technician_user_id: str,
        physical_findings: str,
        diagnostic_observations: str = "",
        repair_category_id: str = "engine_mechanical",
        estimated_days: int = 1,
    ) -> dict[str, Any]:
        """Persist initial or follow-up inspection/diagnostic findings for a service order."""
        so = self._session.get(ServiceOrder, UUID(service_order_id))
        if so is None:
            return {"ok": False, "error": "Service order not found."}
        insp = Inspection(
            service_order_id=so.id,
            technician_user_id=UUID(technician_user_id),
            odometer_reading=so.odometer,
            findings=physical_findings.strip(),
            observations=diagnostic_observations.strip(),
            inspection_status="RECORDED",
            repair_category_id=repair_category_id.strip().lower() or "engine_mechanical",
            estimated_days=max(1, int(estimated_days)),
            recommended_part_ids=[],
            recorded_at=datetime.now(UTC).replace(tzinfo=None),
        )
        if so.repair_plan_status == "NOT_REQUIRED":
            so.repair_plan_status = "PENDING_APPROVAL"
        self._session.add(insp)
        self._session.commit()
        self._session.refresh(insp)
        return {
            "ok": True,
            "inspection_id": str(insp.id),
            "service_order_id": str(so.id),
            "repair_category_id": insp.repair_category_id,
            "estimated_days": insp.estimated_days,
        }
