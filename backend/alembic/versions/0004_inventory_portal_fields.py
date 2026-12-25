"""Add Inventory Manager portal fields on parts and parts_reservations.

Revision ID: 0004_inventory_portal_fields
Revises: 0003_service_plus_allocations
Create Date: 2026-12-26
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_inventory_portal_fields"
down_revision: Union[str, Sequence[str], None] = "0003_service_plus_allocations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("parts", sa.Column("description", sa.Text(), nullable=True))
    op.add_column("parts", sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False))
    op.add_column("parts_reservations", sa.Column("rejection_reason", sa.Text(), nullable=True))
    op.add_column("parts_reservations", sa.Column("reviewed_by_user_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("parts_reservations", sa.Column("reviewed_at", sa.DateTime(), nullable=True))
    op.create_foreign_key(
        "fk_parts_reservations_reviewed_by_user",
        "parts_reservations",
        "users",
        ["reviewed_by_user_id"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint("fk_parts_reservations_reviewed_by_user", "parts_reservations", type_="foreignkey")
    op.drop_column("parts_reservations", "reviewed_at")
    op.drop_column("parts_reservations", "reviewed_by_user_id")
    op.drop_column("parts_reservations", "rejection_reason")
    op.drop_column("parts", "is_active")
    op.drop_column("parts", "description")
