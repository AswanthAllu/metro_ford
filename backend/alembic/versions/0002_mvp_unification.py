"""Additive MVP unification tables and columns

Revision ID: 0002_mvp_unification
Revises: 0001_initial_schema
Create Date: 2026-12-25

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_mvp_unification"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("customers", sa.Column("phone", sa.String(length=30), nullable=True))
    op.add_column("customers", sa.Column("address", sa.Text(), nullable=True))

    op.add_column("vehicle_models", sa.Column("code", sa.String(length=40), nullable=True))
    op.add_column("vehicle_models", sa.Column("year_range", sa.String(length=40), nullable=True))
    op.add_column("vehicle_models", sa.Column("body_style", sa.String(length=60), nullable=True))
    op.add_column("vehicle_models", sa.Column("engine_options", sa.String(length=120), nullable=True))
    op.create_unique_constraint("uq_vehicle_models_code", "vehicle_models", ["code"])

    op.add_column("vehicles", sa.Column("color", sa.String(length=40), nullable=True))
    op.add_column("vehicles", sa.Column("odometer_km", sa.Integer(), nullable=True))

    op.add_column("users", sa.Column("username", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("phone", sa.String(length=30), nullable=True))
    op.add_column("users", sa.Column("role_group", sa.String(length=20), nullable=True))
    op.add_column("users", sa.Column("bay_number", sa.String(length=30), nullable=True))
    op.create_unique_constraint("uq_users_username", "users", ["username"])

    op.add_column("bookings", sa.Column("duration_days", sa.Integer(), server_default=sa.text("1"), nullable=False))
    op.add_column("bookings", sa.Column("source", sa.String(length=30), server_default=sa.text("'STAFF'"), nullable=False))
    op.add_column("bookings", sa.Column("booking_number", sa.String(length=30), nullable=True))
    op.create_unique_constraint("uq_bookings_booking_number", "bookings", ["booking_number"])

    op.create_table(
        "booking_allocations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("booking_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("allocation_date", sa.Date(), nullable=False),
        sa.Column("service_category", sa.String(length=20), nullable=False),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("booking_id", "allocation_date", name="uq_booking_allocation_day"),
    )
    op.create_index("ix_booking_allocations_allocation_date", "booking_allocations", ["allocation_date"])

    op.add_column("service_orders", sa.Column("service_type", sa.String(length=20), server_default=sa.text("'GENERAL'"), nullable=False))
    op.add_column("service_orders", sa.Column("initial_notes", sa.Text(), nullable=True))
    op.add_column("service_orders", sa.Column("repair_plan_status", sa.String(length=30), server_default=sa.text("'NOT_REQUIRED'"), nullable=False))
    op.add_column("service_orders", sa.Column("work_summary", sa.Text(), nullable=True))

    op.create_table(
        "service_checklists",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("service_order_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("item_key", sa.String(length=60), nullable=False),
        sa.Column("label", sa.String(length=150), nullable=False),
        sa.Column("is_required", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("status", sa.String(length=30), server_default=sa.text("'PENDING'"), nullable=False),
        sa.Column("na_reason", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["service_order_id"], ["service_orders.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.add_column("inspections", sa.Column("repair_category_id", sa.String(length=60), nullable=True))
    op.add_column("inspections", sa.Column("estimated_days", sa.Integer(), nullable=True))
    op.add_column("inspections", sa.Column("recommended_part_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("inspections", sa.Column("recorded_at", sa.DateTime(), nullable=True))

    op.add_column("repair_proposals", sa.Column("estimated_days", sa.Integer(), nullable=True))
    op.add_column("repair_proposals", sa.Column("notes", sa.Text(), nullable=True))

    op.add_column("service_tasks", sa.Column("rejection_reason", sa.Text(), nullable=True))
    op.add_column("parts", sa.Column("category", sa.String(length=60), nullable=True))

    op.create_table(
        "stock_movements",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("part_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("service_order_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("transaction_type", sa.String(length=30), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("action_type", sa.String(length=30), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("idempotency_key", sa.String(length=100), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["part_id"], ["parts.id"]),
        sa.ForeignKeyConstraint(["service_order_id"], ["service_orders.id"]),
        sa.ForeignKeyConstraint(["task_id"], ["service_tasks.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("idempotency_key"),
    )

    op.create_table(
        "parts_reservations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("part_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("service_order_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("reserved_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["part_id"], ["parts.id"]),
        sa.ForeignKeyConstraint(["reserved_by_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["service_order_id"], ["service_orders.id"]),
        sa.ForeignKeyConstraint(["task_id"], ["service_tasks.id"]),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "staff_chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("channel", sa.String(length=80), nullable=False),
        sa.Column("sender_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("message_text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["recipient_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["sender_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_staff_chat_messages_channel", "staff_chat_messages", ["channel"])

    op.create_table(
        "user_invitations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=150), nullable=False),
        sa.Column("role", sa.String(length=30), nullable=False),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used_at", sa.DateTime(), nullable=True),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )


def downgrade() -> None:
    op.drop_table("user_invitations")
    op.drop_index("ix_staff_chat_messages_channel", table_name="staff_chat_messages")
    op.drop_table("staff_chat_messages")
    op.drop_table("parts_reservations")
    op.drop_table("stock_movements")
    op.drop_column("parts", "category")
    op.drop_column("service_tasks", "rejection_reason")
    op.drop_column("repair_proposals", "notes")
    op.drop_column("repair_proposals", "estimated_days")
    op.drop_column("inspections", "recorded_at")
    op.drop_column("inspections", "recommended_part_ids")
    op.drop_column("inspections", "estimated_days")
    op.drop_column("inspections", "repair_category_id")
    op.drop_table("service_checklists")
    op.drop_column("service_orders", "work_summary")
    op.drop_column("service_orders", "repair_plan_status")
    op.drop_column("service_orders", "initial_notes")
    op.drop_column("service_orders", "service_type")
    op.drop_index("ix_booking_allocations_allocation_date", table_name="booking_allocations")
    op.drop_table("booking_allocations")
    op.drop_constraint("uq_bookings_booking_number", "bookings", type_="unique")
    op.drop_column("bookings", "booking_number")
    op.drop_column("bookings", "source")
    op.drop_column("bookings", "duration_days")
    op.drop_constraint("uq_users_username", "users", type_="unique")
    op.drop_column("users", "bay_number")
    op.drop_column("users", "role_group")
    op.drop_column("users", "phone")
    op.drop_column("users", "username")
    op.drop_column("vehicles", "odometer_km")
    op.drop_column("vehicles", "color")
    op.drop_constraint("uq_vehicle_models_code", "vehicle_models", type_="unique")
    op.drop_column("vehicle_models", "engine_options")
    op.drop_column("vehicle_models", "body_style")
    op.drop_column("vehicle_models", "year_range")
    op.drop_column("vehicle_models", "code")
    op.drop_column("customers", "address")
    op.drop_column("customers", "phone")
