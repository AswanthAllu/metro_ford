from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.booking_agent import BookingAgent
from app.agents.booking_agent.agent import FALLBACK_REPLY
from app.agents.booking_agent.tools import BookingAgentTools
from app.agents.config import get_vertex_client, is_vertex_configured, make_genai_tools
from app.agents.service_manager_agent import ServiceManagerAgent
from app.agents.service_manager_agent.prompt import SERVICE_MANAGER_SYSTEM_PROMPT
from app.agents.service_manager_agent.tools import ServiceManagerTools
from app.api.customers import get_current_customer
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, require_permission
from app.db.models import (
    Booking,
    ChatMessage,
    ChatSession,
    Customer,
    InventoryStock,
    Part,
    ServiceOrder,
    User,
)
from app.db.session import get_session

router = APIRouter(prefix="/api/chat", tags=["chat"])


class CreateSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=200)


class ChatSessionResponse(BaseModel):
    id: UUID
    title: str | None


class SendMessageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_text: str = Field(min_length=1)


class ChatMessageResponse(BaseModel):
    id: UUID
    session_id: UUID
    sender_type: str
    agent_name: str | None
    message_text: str
    created_at: datetime


def _get_owned_session(
    session: Session, session_id: UUID, customer_id: UUID
) -> ChatSession:
    chat_session = session.get(ChatSession, session_id)
    if chat_session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat session not found.",
        )
    if chat_session.owner_customer_id != customer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this chat session.",
        )
    return chat_session


class AssistantHistoryMessage(BaseModel):
    model_config = ConfigDict(extra="ignore")

    role: str
    content: str


class AssistantChatRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    chatType: Literal["BOOKING", "SERVICE_ASSISTANCE"] = "BOOKING"
    messages: list[AssistantHistoryMessage] = Field(min_length=1)
    contextSnapshot: dict[str, Any] | None = None


def _get_or_create_assistant_session(
    session: Session, actor: AuthenticatedActor, chat_type: str
) -> ChatSession:
    title = f"AI Assistant ({chat_type})"
    if actor.account_type == "CUSTOMER":
        existing = session.scalar(
            select(ChatSession).where(
                ChatSession.owner_customer_id == actor.id,
                ChatSession.title == title,
            )
        )
        if existing is not None:
            return existing
        chat_sess = ChatSession(owner_customer_id=actor.id, owner_user_id=None, title=title)
    else:
        existing = session.scalar(
            select(ChatSession).where(
                ChatSession.owner_user_id == actor.id,
                ChatSession.title == title,
            )
        )
        if existing is not None:
            return existing
        chat_sess = ChatSession(owner_customer_id=None, owner_user_id=actor.id, title=title)
    session.add(chat_sess)
    session.flush()
    return chat_sess


def _build_booking_assistant_reply(
    session: Session,
    settings: Settings,
    actor: AuthenticatedActor,
    user_text: str,
    history: list[dict[str, str]] | None = None,
    context_snapshot: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if actor.account_type == "CUSTOMER":
        reply = BookingAgent(session, settings).respond(
            customer_id=str(actor.id),
            message_text=user_text,
            history=history,
            context_hint=context_snapshot,
        )
        return {"reply": reply, "hasProposedBooking": False}

    tools = BookingAgentTools(session, settings)
    today = date.today()
    days = [today + timedelta(days=i) for i in range(max(1, settings.booking_window_days) + 1)]
    caps = [
        f"{d.isoformat()}: GS {c['general_service_available']}/{c['general_service_limit']}, "
        f"Repair {c['repair_available']}/{c['repair_limit']}"
        for d in days
        for c in [tools.check_booking_availability(d.isoformat())]
    ]
    parts = tools.check_parts_availability()
    in_stock = sum(1 for p in parts if p.get("in_stock"))
    reply = (
        "Live SQLite Capacity & Inventory Summary:\n"
        + "\n".join(f"• {line}" for line in caps)
        + f"\n• Parts in stock: {in_stock}/{len(parts)}"
    )
    if is_vertex_configured(settings):
        try:
            from google.genai import types

            client = get_vertex_client(settings.vertex_project_id, settings.vertex_location)
            transcript = "\n".join(
                f"{m['role']}: {m['content']}" for m in (history or [])[-10:] if m.get("content")
            )
            contents = (
                f"Live availability:\n{reply}\n\n"
                f"Conversation history:\n{transcript or '(none)'}\n\n"
                f"Staff query: {user_text}\n"
                "Answer helpfully and ask a focused follow-up question if customer, vehicle, date, or service type is missing."
            )
            resp = client.models.generate_content(
                model=settings.vertex_model,
                contents=contents,
                config=types.GenerateContentConfig(
                    temperature=0.3,
                    max_output_tokens=1500,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            if resp.text:
                reply = resp.text
        except Exception:
            pass
    return {"reply": reply, "hasProposedBooking": False}


def _build_service_assistant_reply(
    session: Session,
    settings: Settings,
    user_text: str,
    context_snapshot: dict[str, Any] | None,
    history: list[dict[str, str]] | None = None,
    permissions: list[str] | None = None,
) -> dict[str, Any]:
    active_sr = (context_snapshot or {}).get("activeServiceRecord") or {}
    sr_id = active_sr.get("id")
    vehicle_info = active_sr.get("vehicle") or {}
    vehicle_label = (
        f"{vehicle_info.get('modelName') or 'Ford Vehicle'} "
        f"({vehicle_info.get('registrationNumber') or 'N/A'})"
    )

    if sr_id:
        try:
            UUID(str(sr_id))
            analysis = ServiceManagerAgent(session, settings).analyze_inspection(
                service_order_id=str(sr_id),
                vehicle_label=vehicle_label,
            )
            if analysis is not None:
                cost = analysis.get("estimatedCost") or {}
                reply = analysis.get("aiNarrative") or (
                    f"Inspection analysis for {vehicle_label}: "
                    f"Estimated total ₹{cost.get('estimatedTotal', 0):,.2f} "
                    f"(Parts ₹{cost.get('partsTotal', 0):,.2f} + Labour ₹{cost.get('labourTotal', 0):,.2f})."
                )
                return {
                    "reply": reply,
                    "advisorySummary": "; ".join(analysis.get("confirmedObservations") or []) or None,
                    "recommendedChecks": analysis.get("recommendedFurtherChecks") or [],
                    "hasProposedPlan": False,
                }
        except ValueError:
            pass

    sm_tools = ServiceManagerTools(session)
    if is_vertex_configured(settings):
        try:
            from google.genai import types

            client = get_vertex_client(settings.vertex_project_id, settings.vertex_location)
            transcript = "\n".join(
                f"{m['role']}: {m['content']}" for m in (history or [])[-8:] if m.get("content")
            )
            perms = set(permissions or [])
            sm_methods = [
                sm_tools.get_bookings,
                sm_tools.get_active_service_orders,
                sm_tools.get_repair_capacity_and_workload,
                sm_tools.get_alternative_repair_dates,
                sm_tools.get_parts_catalogue_with_stock,
                sm_tools.list_eligible_technicians,
                sm_tools.get_latest_inspection,
                sm_tools.get_service_order_summary,
            ]
            if "workshop.inspect" in perms or "workshop.assign" in perms:
                sm_methods.extend([
                    sm_tools.check_in_booking,
                    sm_tools.create_or_update_repair_proposal,
                ])
            if "workshop.execute" in perms or "workshop.assign" in perms:
                sm_methods.append(sm_tools.update_repair_task_status)
            if "workshop.approve_repair_plan" in perms:
                sm_methods.append(sm_tools.approve_or_reject_repair_plan)
            if "workshop.assign" in perms:
                sm_methods.append(sm_tools.assign_repair_task)
            sm_tool_fns = make_genai_tools(sm_methods)
            resp = client.models.generate_content(
                model=settings.vertex_model,
                contents=(
                    f"Today (Asia/Kolkata): {date.today().isoformat()}\n"
                    f"Conversation history:\n{transcript or '(none)'}\n\n"
                    f"Service Manager query: {user_text}"
                ),
                config=types.GenerateContentConfig(
                    system_instruction=SERVICE_MANAGER_SYSTEM_PROMPT,
                    tools=sm_tool_fns,
                    temperature=0.2,
                    max_output_tokens=1500,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            if resp.text:
                return {
                    "reply": resp.text,
                    "recommendedChecks": [
                        "Review open inspections and parts availability before approving repair tasks."
                    ],
                    "hasProposedPlan": False,
                }
        except Exception:
            pass

    parts_cat = sm_tools.get_parts_catalogue_with_stock()
    low_stock = [p["name"] for p in parts_cat.values() if p["available_qty"] <= 5]
    active_orders = session.scalar(
        select(func.count(ServiceOrder.id)).where(ServiceOrder.status != "COMPLETED")
    ) or 0
    total_bookings = session.scalar(select(func.count(Booking.id))) or 0
    tech_count = session.scalar(
        select(func.count(User.id)).where(User.role == "TECHNICIAN", User.is_active.is_(True))
    ) or 0
    low_stock_parts = session.scalar(
        select(func.count(Part.id))
        .join(InventoryStock, InventoryStock.part_id == Part.id)
        .where((InventoryStock.on_hand_qty - InventoryStock.reserved_qty) <= Part.reorder_level)
    ) or 0

    summary = (
        f"Live Workshop Status (SQLite): {total_bookings} booking(s), "
        f"{active_orders} open service order(s), {tech_count} active technician(s), "
        f"{len(parts_cat)} catalog part(s) ({low_stock_parts} at/below reorder level)."
    )
    if low_stock:
        summary += f" Low stock items: {', '.join(low_stock[:5])}."

    return {
        "reply": summary,
        "advisorySummary": summary,
        "recommendedChecks": [
            "Review open inspections and parts availability before approving repair tasks."
        ],
        "hasProposedPlan": False,
    }


def _is_failed_ai_reply(reply_text: str) -> bool:
    clean = reply_text.strip()
    return (
        not clean
        or clean.startswith("[Vertex AI error:")
        or FALLBACK_REPLY in clean
    )


@router.post("")
def assistant_chat(
    payload: AssistantChatRequest,
    actor: AuthenticatedActor = Depends(require_permission("assistant.use")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    user_messages = [m.content.strip() for m in payload.messages if m.role == "user" and m.content.strip()]
    user_text = user_messages[-1] if user_messages else payload.messages[-1].content.strip()
    if not user_text:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Message cannot be empty.")

    history = [
        {"role": m.role, "content": m.content.strip()}
        for m in payload.messages[:-1]
        if m.content.strip()
    ]

    if payload.chatType == "SERVICE_ASSISTANCE":
        if actor.account_type == "CUSTOMER" or (
            "workshop.view" not in actor.permissions and "inventory.view" not in actor.permissions
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Service assistance chat is restricted to authorized workshop/inventory staff.",
            )
        data = _build_service_assistant_reply(
            session,
            settings,
            user_text,
            payload.contextSnapshot,
            history=history,
            permissions=actor.permissions,
        )
        agent_name = ServiceManagerAgent.AGENT_NAME
    else:
        if "booking.view" not in actor.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Booking assistant chat requires booking.view permission.",
            )
        data = _build_booking_assistant_reply(
            session,
            settings,
            actor,
            user_text,
            history=history,
            context_snapshot=payload.contextSnapshot,
        )
        agent_name = BookingAgent.AGENT_NAME

    reply_str = str(data.get("reply") or "")
    if _is_failed_ai_reply(reply_str):
        data["persisted"] = False
        data["isError"] = True
        return {"data": data}

    now = datetime.now(UTC).replace(tzinfo=None)
    chat_sess = _get_or_create_assistant_session(session, actor, payload.chatType)
    session.add(
        ChatMessage(
            session_id=chat_sess.id,
            sender_type=actor.account_type,
            sender_id=actor.id,
            agent_name=None,
            message_text=user_text,
            metadata_json={"chatType": payload.chatType},
            created_at=now,
        )
    )
    session.add(
        ChatMessage(
            session_id=chat_sess.id,
            sender_type="AI",
            sender_id=None,
            agent_name=agent_name,
            message_text=reply_str,
            metadata_json={"chatType": payload.chatType},
            created_at=now,
        )
    )
    session.commit()
    data["persisted"] = True
    return {"data": data}


@router.post("/sessions", response_model=ChatSessionResponse, status_code=status.HTTP_201_CREATED)
def create_chat_session(
    payload: CreateSessionRequest,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> ChatSessionResponse:
    chat_session = ChatSession(
        owner_customer_id=current_customer.id,
        owner_user_id=None,
        title=payload.title,
    )
    session.add(chat_session)
    session.commit()
    session.refresh(chat_session)
    return ChatSessionResponse(id=chat_session.id, title=chat_session.title)


@router.get("/sessions", response_model=list[ChatSessionResponse])
def list_chat_sessions(
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> list[ChatSessionResponse]:
    rows = session.scalars(
        select(ChatSession).where(ChatSession.owner_customer_id == current_customer.id)
    ).all()
    return [ChatSessionResponse(id=r.id, title=r.title) for r in rows]


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse])
def get_chat_messages(
    session_id: UUID,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> list[ChatMessageResponse]:
    _get_owned_session(session, session_id, current_customer.id)
    rows = session.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc())
    ).all()
    return [
        ChatMessageResponse(
            id=m.id,
            session_id=m.session_id,
            sender_type=m.sender_type,
            agent_name=m.agent_name,
            message_text=m.message_text,
            created_at=m.created_at,
        )
        for m in rows
    ]


@router.post("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse], status_code=status.HTTP_201_CREATED)
def send_chat_message(
    session_id: UUID,
    payload: SendMessageRequest,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> list[ChatMessageResponse]:
    _get_owned_session(session, session_id, current_customer.id)
    now = datetime.now(UTC).replace(tzinfo=None)
    user_msg = ChatMessage(
        session_id=session_id,
        sender_type="CUSTOMER",
        sender_id=current_customer.id,
        agent_name=None,
        message_text=payload.message_text,
        created_at=now,
    )
    prior_rows = session.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc())
    ).all()
    history = [
        {
            "role": "assistant" if m.sender_type == "AI" else "user",
            "content": m.message_text,
        }
        for m in prior_rows
    ]
    agent = BookingAgent(session, settings)
    reply_text = agent.respond(
        customer_id=str(current_customer.id),
        message_text=payload.message_text,
        history=history,
    )
    ai_msg = ChatMessage(
        session_id=session_id,
        sender_type="AI",
        sender_id=None,
        agent_name=BookingAgent.AGENT_NAME,
        message_text=reply_text,
        created_at=now,
    )
    if not _is_failed_ai_reply(reply_text):
        session.add(user_msg)
        session.add(ai_msg)
        session.commit()
        session.refresh(user_msg)
        session.refresh(ai_msg)
    return [
        ChatMessageResponse(
            id=m.id,
            session_id=m.session_id,
            sender_type=m.sender_type,
            agent_name=m.agent_name,
            message_text=m.message_text,
            created_at=m.created_at,
        )
        for m in (user_msg, ai_msg)
    ]
