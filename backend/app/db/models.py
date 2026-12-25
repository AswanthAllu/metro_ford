from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    Sequence,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


user_code_sequence = Sequence("users_display_code_seq", metadata=Base.metadata)
task_code_sequence = Sequence("service_tasks_display_code_seq", metadata=Base.metadata)


class UUIDPrimaryKey:
    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)


class Customer(UUIDPrimaryKey, Base):
    __tablename__ = "customers"

    name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(30))
    address: Mapped[str | None] = mapped_column(Text)


class VehicleModel(UUIDPrimaryKey, Base):
    __tablename__ = "vehicle_models"

    model_name: Mapped[str] = mapped_column(String(100), nullable=False)
    variant: Mapped[str | None] = mapped_column(String(100))
    fuel_type: Mapped[str] = mapped_column(String(30), nullable=False)
    code: Mapped[str | None] = mapped_column(String(40), unique=True)
    year_range: Mapped[str | None] = mapped_column(String(40))
    body_style: Mapped[str | None] = mapped_column(String(60))
    engine_options: Mapped[str | None] = mapped_column(String(120))


class Vehicle(UUIDPrimaryKey, Base):
    __tablename__ = "vehicles"

    customer_id: Mapped[UUID] = mapped_column(ForeignKey("customers.id"), nullable=False)
    vehicle_model_id: Mapped[UUID] = mapped_column(ForeignKey("vehicle_models.id"), nullable=False)
    registration_number: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    manufacturing_year: Mapped[int | None] = mapped_column(SmallInteger)
    vin: Mapped[str | None] = mapped_column(String(50), unique=True)
    color: Mapped[str | None] = mapped_column(String(40))
    odometer_km: Mapped[int | None] = mapped_column(Integer)


class User(UUIDPrimaryKey, Base):
    __tablename__ = "users"

    name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False)
    skills: Mapped[Any | None] = mapped_column(JSONB)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    display_code: Mapped[str] = mapped_column(
        String(30), unique=True, nullable=False,
        server_default=text("'EMP-' || nextval('users_display_code_seq')::text"),
    )
    username: Mapped[str | None] = mapped_column(String(100), unique=True)
    phone: Mapped[str | None] = mapped_column(String(30))
    role_group: Mapped[str | None] = mapped_column(String(20))
    bay_number: Mapped[str | None] = mapped_column(String(30))
    created_at: Mapped[datetime | None] = mapped_column(DateTime)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime)


class ServiceType(UUIDPrimaryKey, Base):
    __tablename__ = "service_types"

    name: Mapped[str] = mapped_column(String(150), nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    estimated_duration: Mapped[int | None] = mapped_column(Integer)
    base_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))


class Booking(UUIDPrimaryKey, Base):
    __tablename__ = "bookings"

    customer_id: Mapped[UUID] = mapped_column(ForeignKey("customers.id"), nullable=False)
    vehicle_id: Mapped[UUID] = mapped_column(ForeignKey("vehicles.id"), nullable=False)
    service_type_id: Mapped[UUID] = mapped_column(ForeignKey("service_types.id"), nullable=False)
    booking_date: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    customer_concern: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"), default=1)
    source: Mapped[str] = mapped_column(String(30), nullable=False, server_default=text("'STAFF'"), default="STAFF")
    booking_number: Mapped[str | None] = mapped_column(String(30), unique=True)


class BookingAllocation(UUIDPrimaryKey, Base):
    __tablename__ = "booking_allocations"
    __table_args__ = (
        UniqueConstraint("booking_id", "allocation_date", "service_category", name="uq_booking_allocation_day_category"),
    )

    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False)
    allocation_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    service_category: Mapped[str] = mapped_column(String(20), nullable=False)


class ServiceOrder(UUIDPrimaryKey, Base):
    __tablename__ = "service_orders"

    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id"), unique=True, nullable=False)
    odometer: Mapped[int] = mapped_column(Integer, nullable=False)
    concern: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    check_in_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime)
    service_type: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'GENERAL'"), default="GENERAL")
    initial_notes: Mapped[str | None] = mapped_column(Text)
    repair_plan_status: Mapped[str] = mapped_column(String(30), nullable=False, server_default=text("'NOT_REQUIRED'"), default="NOT_REQUIRED")
    work_summary: Mapped[str | None] = mapped_column(Text)


class ServiceChecklist(UUIDPrimaryKey, Base):
    __tablename__ = "service_checklists"

    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id", ondelete="CASCADE"), nullable=False)
    item_key: Mapped[str] = mapped_column(String(60), nullable=False)
    label: Mapped[str] = mapped_column(String(150), nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"), default=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, server_default=text("'PENDING'"), default="PENDING")
    na_reason: Mapped[str | None] = mapped_column(Text)


class Inspection(UUIDPrimaryKey, Base):
    __tablename__ = "inspections"

    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id"), nullable=False)
    technician_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    odometer_reading: Mapped[int] = mapped_column(Integer, nullable=False)
    findings: Mapped[str | None] = mapped_column(Text)
    observations: Mapped[str | None] = mapped_column(Text)
    inspection_status: Mapped[str] = mapped_column(String(30), nullable=False)
    repair_category_id: Mapped[str | None] = mapped_column(String(60))
    estimated_days: Mapped[int | None] = mapped_column(Integer, default=1)
    recommended_part_ids: Mapped[Any | None] = mapped_column(JSONB)
    recorded_at: Mapped[datetime | None] = mapped_column(DateTime)


class RepairProposal(UUIDPrimaryKey, Base):
    __tablename__ = "repair_proposals"
    __table_args__ = (
        UniqueConstraint("service_order_id", "revision_no", name="uq_repair_proposal_revision"),
    )

    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id"), nullable=False)
    revision_no: Mapped[int] = mapped_column(Integer, nullable=False)
    items: Mapped[Any] = mapped_column(JSONB, nullable=False)
    estimated_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    manager_status: Mapped[str] = mapped_column(String(30), nullable=False)
    customer_status: Mapped[str] = mapped_column(String(30), nullable=False)
    estimated_days: Mapped[int | None] = mapped_column(Integer, default=1)
    notes: Mapped[str | None] = mapped_column(Text)


class ServiceTask(UUIDPrimaryKey, Base):
    __tablename__ = "service_tasks"

    display_code: Mapped[str] = mapped_column(
        String(30), unique=True, nullable=False,
        server_default=text("'TASK-' || nextval('service_tasks_display_code_seq')::text"),
    )
    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id"), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    task_type: Mapped[str] = mapped_column(String(30), nullable=False)
    required_skill: Mapped[str | None] = mapped_column(String(100))
    assigned_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    completion_notes: Mapped[str | None] = mapped_column(Text)
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime)
    started_at: Mapped[datetime | None] = mapped_column(DateTime)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime)
    manager_approved_at: Mapped[datetime | None] = mapped_column(DateTime)


class Part(UUIDPrimaryKey, Base):
    __tablename__ = "parts"

    part_number: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(String(60))
    compatible_models: Mapped[Any | None] = mapped_column(JSONB)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    reorder_level: Mapped[int | None] = mapped_column(Integer, server_default=text("5"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"), default=True)


class InventoryStock(UUIDPrimaryKey, Base):
    __tablename__ = "inventory_stock"

    part_id: Mapped[UUID] = mapped_column(ForeignKey("parts.id"), unique=True, nullable=False)
    on_hand_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    reserved_qty: Mapped[int] = mapped_column(Integer, nullable=False)


class StockMovement(UUIDPrimaryKey, Base):
    __tablename__ = "stock_movements"

    part_id: Mapped[UUID] = mapped_column(ForeignKey("parts.id"), nullable=False)
    service_order_id: Mapped[UUID | None] = mapped_column(ForeignKey("service_orders.id"))
    task_id: Mapped[UUID | None] = mapped_column(ForeignKey("service_tasks.id"))
    transaction_type: Mapped[str] = mapped_column(String(30), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    action_type: Mapped[str | None] = mapped_column(String(30))
    reason: Mapped[str | None] = mapped_column(Text)
    actor_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    idempotency_key: Mapped[str | None] = mapped_column(String(100), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class PartsReservation(UUIDPrimaryKey, Base):
    __tablename__ = "parts_reservations"

    part_id: Mapped[UUID] = mapped_column(ForeignKey("parts.id"), nullable=False)
    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id"), nullable=False)
    task_id: Mapped[UUID | None] = mapped_column(ForeignKey("service_tasks.id"))
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    reserved_by_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    reviewed_by_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class StaffChatMessage(UUIDPrimaryKey, Base):
    __tablename__ = "staff_chat_messages"

    channel: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    sender_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    recipient_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    message_text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class UserInvitation(UUIDPrimaryKey, Base):
    __tablename__ = "user_invitations"

    email: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_by_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))


class Approval(UUIDPrimaryKey, Base):
    __tablename__ = "approvals"
    __table_args__ = (
        CheckConstraint(
            "(actor_user_id IS NOT NULL AND actor_customer_id IS NULL) OR "
            "(actor_user_id IS NULL AND actor_customer_id IS NOT NULL)",
            name="ck_approvals_exactly_one_actor",
        ),
        CheckConstraint(
            "(approval_type IN ('PROPOSAL_MANAGER', 'PROPOSAL_CUSTOMER') "
            "AND proposal_id IS NOT NULL AND task_id IS NULL) OR "
            "(approval_type = 'TASK_COMPLETION' AND task_id IS NOT NULL AND proposal_id IS NULL)",
            name="ck_approvals_target_type",
        ),
    )

    service_order_id: Mapped[UUID] = mapped_column(ForeignKey("service_orders.id"), nullable=False)
    proposal_id: Mapped[UUID | None] = mapped_column(ForeignKey("repair_proposals.id"))
    task_id: Mapped[UUID | None] = mapped_column(ForeignKey("service_tasks.id"))
    approval_type: Mapped[str] = mapped_column(String(40), nullable=False)
    actor_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    actor_customer_id: Mapped[UUID | None] = mapped_column(ForeignKey("customers.id"))
    decision: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class ChatSession(UUIDPrimaryKey, Base):
    __tablename__ = "chat_sessions"
    __table_args__ = (
        CheckConstraint(
            "(owner_customer_id IS NOT NULL AND owner_user_id IS NULL) OR "
            "(owner_customer_id IS NULL AND owner_user_id IS NOT NULL)",
            name="ck_chat_sessions_exactly_one_owner",
        ),
    )

    owner_customer_id: Mapped[UUID | None] = mapped_column(ForeignKey("customers.id"))
    owner_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str | None] = mapped_column(String(200))


class ChatMessage(UUIDPrimaryKey, Base):
    __tablename__ = "chat_messages"

    session_id: Mapped[UUID] = mapped_column(ForeignKey("chat_sessions.id"), nullable=False)
    sender_type: Mapped[str] = mapped_column(String(20), nullable=False)
    sender_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    agent_name: Mapped[str | None] = mapped_column(String(100))
    message_text: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[Any | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class AuditLog(UUIDPrimaryKey, Base):
    __tablename__ = "audit_logs"

    actor_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    actor_name: Mapped[str | None] = mapped_column(String(150))
    actor_email: Mapped[str | None] = mapped_column(String(255))
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(String(60), nullable=False)
    target_id: Mapped[str] = mapped_column(String(120), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    before_json: Mapped[Any | None] = mapped_column(JSONB)
    after_json: Mapped[Any | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)


class SystemSetting(UUIDPrimaryKey, Base):
    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    value_json: Mapped[Any] = mapped_column(JSONB, nullable=False)
    updated_by_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
