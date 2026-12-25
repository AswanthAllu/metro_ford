from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.customers import get_current_customer
from app.db.models import Approval, Booking, Customer, RepairProposal, ServiceOrder
from app.db.session import get_session

router = APIRouter(prefix="/api/proposals", tags=["proposals"])


class ProposalResponse(BaseModel):
    id: UUID
    service_order_id: UUID
    revision_no: int
    items: Any
    estimated_total: Decimal
    manager_status: str
    customer_status: str


class ProposalDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["APPROVED", "REJECTED"]
    reason: str | None = None


def _get_owned_proposal(
    session: Session, proposal_id: UUID, customer_id: UUID
) -> RepairProposal:
    stmt = (
        select(RepairProposal)
        .join(ServiceOrder, RepairProposal.service_order_id == ServiceOrder.id)
        .join(Booking, ServiceOrder.booking_id == Booking.id)
        .where(RepairProposal.id == proposal_id)
    )
    proposal = session.scalar(stmt)
    if proposal is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repair proposal not found.",
        )
    owner_id = session.scalar(
        select(Booking.customer_id)
        .join(ServiceOrder, ServiceOrder.booking_id == Booking.id)
        .where(ServiceOrder.id == proposal.service_order_id)
    )
    if owner_id != customer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this repair proposal.",
        )
    return proposal


@router.get("/{proposal_id}", response_model=ProposalResponse)
def get_proposal(
    proposal_id: UUID,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> ProposalResponse:
    proposal = _get_owned_proposal(session, proposal_id, current_customer.id)
    return ProposalResponse(
        id=proposal.id,
        service_order_id=proposal.service_order_id,
        revision_no=proposal.revision_no,
        items=proposal.items,
        estimated_total=proposal.estimated_total,
        manager_status=proposal.manager_status,
        customer_status=proposal.customer_status,
    )


@router.post("/{proposal_id}/decision", response_model=ProposalResponse)
def decide_proposal(
    proposal_id: UUID,
    payload: ProposalDecisionRequest,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> ProposalResponse:
    proposal = _get_owned_proposal(session, proposal_id, current_customer.id)
    order = session.scalar(
        select(ServiceOrder).where(ServiceOrder.id == proposal.service_order_id).with_for_update()
    )
    proposal = session.scalar(
        select(RepairProposal).where(RepairProposal.id == proposal.id)
        .with_for_update().execution_options(populate_existing=True)
    )
    latest_id = session.scalar(
        select(RepairProposal.id).where(RepairProposal.service_order_id == order.id)
        .order_by(RepairProposal.revision_no.desc()).limit(1)
    )
    if proposal.id != latest_id or proposal.customer_status != "PENDING" or order.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="This proposal is no longer awaiting a customer decision.")
    if order.service_type == "GENERAL":
        if proposal.manager_status != "PENDING":
            raise HTTPException(status_code=409, detail="This proposal is no longer awaiting a customer decision.")
    elif proposal.manager_status != "APPROVED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Proposal must be approved by a manager before customer decision.",
        )

    proposal.customer_status = payload.decision
    approval = Approval(
        service_order_id=proposal.service_order_id,
        proposal_id=proposal.id,
        task_id=None,
        approval_type="PROPOSAL_CUSTOMER",
        actor_user_id=None,
        actor_customer_id=current_customer.id,
        decision=payload.decision,
        reason=payload.reason,
        decided_at=datetime.now(UTC).replace(tzinfo=None),
    )
    session.add(approval)
    session.commit()
    session.refresh(proposal)
    return ProposalResponse(
        id=proposal.id,
        service_order_id=proposal.service_order_id,
        revision_no=proposal.revision_no,
        items=proposal.items,
        estimated_total=proposal.estimated_total,
        manager_status=proposal.manager_status,
        customer_status=proposal.customer_status,
    )
