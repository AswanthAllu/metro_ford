from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.agents.booking_agent import BookingAgent
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, get_current_actor, require_permission
from app.db.models import Booking, ChatMessage, ChatSession, StaffChatMessage, User
from app.db.session import get_session

router = APIRouter(prefix="/api/chat", tags=["chat"])
staff_chat_router = APIRouter(prefix="/api/staff-chat", tags=["staff-chat"])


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


def _get_booking_chat_actor(
    actor: AuthenticatedActor = Depends(get_current_actor),
) -> AuthenticatedActor:
    if actor.account_type == "CUSTOMER" or actor.role in ("SERVICE_DESK", "ADMIN"):
        return actor
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Customer or Service Desk role required.",
    )


def _get_owned_session(
    session: Session, session_id: UUID, actor: AuthenticatedActor
) -> ChatSession:
    chat_session = session.get(ChatSession, session_id)
    if chat_session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat session not found.",
        )
    owner_id = (
        chat_session.owner_customer_id
        if actor.account_type == "CUSTOMER"
        else chat_session.owner_user_id
    )
    if owner_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this chat session.",
        )
    return chat_session


@router.post("/sessions", response_model=ChatSessionResponse, status_code=status.HTTP_201_CREATED)
def create_chat_session(
    payload: CreateSessionRequest,
    actor: AuthenticatedActor = Depends(_get_booking_chat_actor),
    session: Session = Depends(get_session),
) -> ChatSessionResponse:
    is_cust = actor.account_type == "CUSTOMER"
    chat_session = ChatSession(
        owner_customer_id=actor.id if is_cust else None,
        owner_user_id=None if is_cust else actor.id,
        title=payload.title,
    )
    session.add(chat_session)
    session.commit()
    session.refresh(chat_session)
    return ChatSessionResponse(id=chat_session.id, title=chat_session.title)


@router.get("/sessions", response_model=list[ChatSessionResponse])
def list_chat_sessions(
    actor: AuthenticatedActor = Depends(_get_booking_chat_actor),
    session: Session = Depends(get_session),
) -> list[ChatSessionResponse]:
    col = (
        ChatSession.owner_customer_id
        if actor.account_type == "CUSTOMER"
        else ChatSession.owner_user_id
    )
    rows = session.scalars(select(ChatSession).where(col == actor.id)).all()
    return [ChatSessionResponse(id=r.id, title=r.title) for r in rows]


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse])
def get_chat_messages(
    session_id: UUID,
    actor: AuthenticatedActor = Depends(_get_booking_chat_actor),
    session: Session = Depends(get_session),
) -> list[ChatMessageResponse]:
    _get_owned_session(session, session_id, actor)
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
    actor: AuthenticatedActor = Depends(_get_booking_chat_actor),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> list[ChatMessageResponse]:
    _get_owned_session(session, session_id, actor)
    is_customer = actor.account_type == "CUSTOMER"
    existing_booking_ids = (
        set(
            session.scalars(
                select(Booking.id).where(
                    Booking.customer_id == actor.id,
                    Booking.source == "AI_ASSISTANT",
                )
            ).all()
        )
        if is_customer
        else set()
    )
    prior_msgs = session.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc())
    ).all()
    history = [
        {
            "role": "assistant" if m.sender_type == "AI" else "user",
            "content": m.message_text,
        }
        for m in prior_msgs
    ]
    now = datetime.now(UTC).replace(tzinfo=None)
    is_cust = actor.account_type == "CUSTOMER"
    user_msg = ChatMessage(
        session_id=session_id,
        sender_type="CUSTOMER" if is_cust else "STAFF",
        sender_id=actor.id,
        agent_name=None,
        message_text=payload.message_text,
        created_at=now,
    )
    agent = BookingAgent(session, settings)
    reply_text = agent.respond(
        customer_id=str(actor.id) if is_cust else None,
        message_text=payload.message_text,
        history=history,
        is_staff_desk=not is_cust,
        staff_name=actor.full_name,
    )
    if is_customer:
        created_booking = session.scalar(
            select(Booking.id)
            .where(
                Booking.customer_id == actor.id,
                Booking.source == "AI_ASSISTANT",
                Booking.id.not_in(existing_booking_ids),
            )
            .limit(1)
        )
        if created_booking is not None:
            reply_text = f"{reply_text.rstrip()} ✅"
    ai_msg = ChatMessage(
        session_id=session_id,
        sender_type="AI",
        sender_id=None,
        agent_name=BookingAgent.AGENT_NAME,
        message_text=reply_text,
        created_at=now,
    )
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


class StaffChatCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    channel: str = Field(default="WORKSHOP_GENERAL", min_length=1, max_length=80)
    recipient_user_id: UUID | None = None
    message_text: str = Field(min_length=1, max_length=2000)


@staff_chat_router.get("/messages")
def list_staff_chat_messages(
    channel: str = Query(default="WORKSHOP_GENERAL"),
    actor: AuthenticatedActor = Depends(require_permission("chat.staff")),
    session: Session = Depends(get_session),
) -> dict:
    rows = session.execute(
        select(StaffChatMessage, User)
        .join(User, StaffChatMessage.sender_user_id == User.id)
        .where(StaffChatMessage.channel == channel)
        .where(or_(
            StaffChatMessage.recipient_user_id.is_(None),
            StaffChatMessage.sender_user_id == actor.id,
            StaffChatMessage.recipient_user_id == actor.id,
        ))
        .order_by(StaffChatMessage.created_at.asc())
    ).all()
    return {
        "data": [
            {
                "id": str(msg.id),
                "channel": msg.channel,
                "sender_user_id": str(msg.sender_user_id),
                "sender_name": sender.name,
                "sender_role": sender.role,
                "recipient_user_id": str(msg.recipient_user_id) if msg.recipient_user_id else None,
                "message_text": msg.message_text,
                "created_at": msg.created_at.isoformat(),
            }
            for msg, sender in rows
        ]
    }


@staff_chat_router.post("/messages", status_code=status.HTTP_201_CREATED)
def post_staff_chat_message(
    payload: StaffChatCreateRequest,
    actor: AuthenticatedActor = Depends(require_permission("chat.staff")),
    session: Session = Depends(get_session),
) -> dict:
    now = datetime.now(UTC).replace(tzinfo=None)
    msg = StaffChatMessage(
        channel=payload.channel.strip(),
        sender_user_id=actor.id,
        recipient_user_id=payload.recipient_user_id,
        message_text=payload.message_text.strip(),
        created_at=now,
    )
    session.add(msg)
    session.commit()
    session.refresh(msg)
    return {
        "data": {
            "id": str(msg.id),
            "channel": msg.channel,
            "sender_user_id": str(msg.sender_user_id),
            "sender_name": actor.full_name,
            "sender_role": actor.role,
            "recipient_user_id": str(msg.recipient_user_id) if msg.recipient_user_id else None,
            "message_text": msg.message_text,
            "created_at": msg.created_at.isoformat(),
        }
    }
