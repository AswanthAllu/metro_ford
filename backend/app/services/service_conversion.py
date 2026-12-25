"""Atomic General Service to Service Plus Repair conversion."""

from datetime import date, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Booking, BookingAllocation, Inspection, RepairProposal, ServiceOrder, ServiceType
from app.repositories.booking import BookingRepository


def convert_to_service_plus(
    session: Session, service_order_id: UUID, start_date: date, repair_capacity: int
) -> Booking:
    if session.get_bind().dialect.name != "postgresql":
        raise HTTPException(status_code=503, detail="Conversion requires PostgreSQL capacity locking.")

    order = session.scalar(
        select(ServiceOrder).where(ServiceOrder.id == service_order_id).with_for_update()
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    booking = session.scalar(select(Booking).where(Booking.id == order.booking_id).with_for_update())
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    service_type = session.get(ServiceType, booking.service_type_id)
    if order.service_type != "GENERAL" or service_type is None or service_type.category != "SERVICE":
        raise HTTPException(status_code=409, detail="This booking has already been converted or is not General Service.")
    if order.status == "COMPLETED" or booking.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(status_code=409, detail="Completed or cancelled services cannot be converted.")

    proposal = session.scalar(
        select(RepairProposal)
        .where(RepairProposal.service_order_id == order.id)
        .order_by(RepairProposal.revision_no.desc())
        .with_for_update()
    )
    if proposal is None or proposal.customer_status != "APPROVED" or proposal.manager_status != "APPROVED":
        raise HTTPException(status_code=409, detail="Customer and Service Manager approval are required.")
    if session.scalar(select(Inspection.id).where(Inspection.service_order_id == order.id)) is None:
        raise HTTPException(status_code=409, detail="A recorded inspection is required before conversion.")
    if not isinstance(proposal.items, list) or not proposal.items or any(
        not isinstance(item, dict)
        or not isinstance(item.get("description"), str) or not item["description"].strip()
        or not isinstance(item.get("category"), str) or not item["category"].strip()
        for item in proposal.items
    ):
        raise HTTPException(status_code=409, detail="The approved proposal must contain repair work and required skills.")
    duration = proposal.estimated_days
    if duration not in (2, 3):
        raise HTTPException(status_code=409, detail="Approved repair duration must be two or three days.")
    if start_date < date.today() or start_date < booking.booking_date.date():
        raise HTTPException(status_code=422, detail="Repair start date cannot be before today or the booking date.")

    plus_type = session.scalar(select(ServiceType).where(ServiceType.category == "BOTH").order_by(ServiceType.id))
    if plus_type is None:
        raise HTTPException(status_code=503, detail="Service Plus service type is not configured; apply the migration.")

    repo = BookingRepository(session)
    days = [start_date + timedelta(days=offset) for offset in range(duration)]
    for day in days:
        repo.acquire_capacity_lock(day)
    for day in days:
        if repo.count_active_by_date_and_categories(day, ("REPAIR", "BOTH")) >= min(5, repair_capacity):
            raise HTTPException(status_code=409, detail=f"Repair capacity is full for {day.isoformat()}.")

    allocations = session.scalars(
        select(BookingAllocation).where(BookingAllocation.booking_id == booking.id)
    ).all()
    if any(row.service_category == "REPAIR" for row in allocations):
        raise HTTPException(status_code=409, detail="This booking already has repair allocations.")
    if not any(row.service_category == "GENERAL" for row in allocations):
        session.add(BookingAllocation(
            booking_id=booking.id, allocation_date=booking.booking_date.date(), service_category="GENERAL"
        ))
    for day in days:
        session.add(BookingAllocation(booking_id=booking.id, allocation_date=day, service_category="REPAIR"))
    booking.service_type_id = plus_type.id
    booking.duration_days = duration
    order.service_type = "BOTH"
    session.flush()
    return booking
