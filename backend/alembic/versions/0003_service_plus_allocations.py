"""Allow General Service and Repair allocations for the same booking and day.

Revision ID: 0003_service_plus_allocations
Revises: 0002_mvp_unification
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_service_plus_allocations"
down_revision: Union[str, Sequence[str], None] = "0002_mvp_unification"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SERVICE_PLUS_ID = "9080dcd7-d600-4204-9996-3b8728ebfbec"


def upgrade() -> None:
    op.drop_constraint("uq_booking_allocation_day", "booking_allocations", type_="unique")
    op.create_unique_constraint(
        "uq_booking_allocation_day_category",
        "booking_allocations",
        ["booking_id", "allocation_date", "service_category"],
    )
    op.execute(
        sa.text(
            f"INSERT INTO service_types (id, name, category) "
            f"SELECT '{SERVICE_PLUS_ID}', 'General Service + Repair', 'BOTH' "
            "WHERE NOT EXISTS (SELECT 1 FROM service_types WHERE category = 'BOTH')"
        )
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM bookings b JOIN service_types st ON st.id = b.service_type_id
            WHERE st.category = 'BOTH'
          ) OR EXISTS (
            SELECT 1 FROM booking_allocations
            GROUP BY booking_id, allocation_date HAVING count(*) > 1
          ) THEN
            RAISE EXCEPTION 'Cannot downgrade while Service Plus bookings or overlapping allocations exist';
          END IF;
        END $$;
        """
    )
    op.drop_constraint("uq_booking_allocation_day_category", "booking_allocations", type_="unique")
    op.create_unique_constraint("uq_booking_allocation_day", "booking_allocations", ["booking_id", "allocation_date"])
    op.execute(sa.text(
        f"DELETE FROM service_types WHERE id = '{SERVICE_PLUS_ID}' "
        "AND NOT EXISTS (SELECT 1 FROM bookings WHERE service_type_id = service_types.id)"
    ))
