from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateSequence, CreateTable

from app.db.models import (
    Base,
    task_code_sequence,
    user_code_sequence,
)

EXPECTED_TABLES = {
    "customers",
    "vehicle_models",
    "vehicles",
    "users",
    "service_types",
    "bookings",
    "service_orders",
    "inspections",
    "repair_proposals",
    "service_tasks",
    "parts",
    "inventory_stock",
    "approvals",
    "chat_sessions",
    "chat_messages",
}


def test_all_15_core_tables_present() -> None:
    assert EXPECTED_TABLES.issubset(set(Base.metadata.tables.keys()))


def test_postgresql_ddl_compiles_for_all_tables_and_sequences() -> None:
    dialect = postgresql.dialect()
    user_seq_ddl = str(CreateSequence(user_code_sequence).compile(dialect=dialect))
    task_seq_ddl = str(CreateSequence(task_code_sequence).compile(dialect=dialect))

    assert "users_display_code_seq" in user_seq_ddl
    assert "service_tasks_display_code_seq" in task_seq_ddl

    for table_name in EXPECTED_TABLES:
        table = Base.metadata.tables[table_name]
        ddl = str(CreateTable(table).compile(dialect=dialect))
        assert f"CREATE TABLE {table_name}" in ddl


def test_foreign_keys_and_staff_user_references() -> None:
    tables = Base.metadata.tables

    def fk_targets(table_name: str) -> dict[str, str]:
        return {
            fk.parent.name: f"{fk.column.table.name}.{fk.column.name}"
            for fk in tables[table_name].foreign_keys
        }

    assert fk_targets("vehicles") == {
        "customer_id": "customers.id",
        "vehicle_model_id": "vehicle_models.id",
    }
    assert fk_targets("bookings") == {
        "customer_id": "customers.id",
        "vehicle_id": "vehicles.id",
        "service_type_id": "service_types.id",
    }
    assert fk_targets("service_orders") == {"booking_id": "bookings.id"}
    assert fk_targets("inspections") == {
        "service_order_id": "service_orders.id",
        "technician_user_id": "users.id",
    }
    assert fk_targets("repair_proposals") == {"service_order_id": "service_orders.id"}
    assert fk_targets("service_tasks") == {
        "service_order_id": "service_orders.id",
        "assigned_user_id": "users.id",
    }
    assert fk_targets("inventory_stock") == {"part_id": "parts.id"}
    assert fk_targets("approvals") == {
        "service_order_id": "service_orders.id",
        "proposal_id": "repair_proposals.id",
        "task_id": "service_tasks.id",
        "actor_user_id": "users.id",
        "actor_customer_id": "customers.id",
    }
    assert fk_targets("chat_sessions") == {
        "owner_customer_id": "customers.id",
        "owner_user_id": "users.id",
    }
    assert fk_targets("chat_messages") == {"session_id": "chat_sessions.id"}


def test_uniqueness_constraints() -> None:
    tables = Base.metadata.tables

    assert tables["customers"].c.email.unique is True
    assert tables["vehicles"].c.registration_number.unique is True
    assert tables["vehicles"].c.vin.unique is True
    assert tables["users"].c.email.unique is True
    assert tables["users"].c.display_code.unique is True
    assert tables["service_orders"].c.booking_id.unique is True
    assert tables["service_tasks"].c.display_code.unique is True
    assert tables["parts"].c.part_number.unique is True
    assert tables["inventory_stock"].c.part_id.unique is True

    proposal_uniques = {
        c.name: [col.name for col in c.columns]
        for c in tables["repair_proposals"].constraints
        if c.__class__.__name__ == "UniqueConstraint"
    }
    assert proposal_uniques.get("uq_repair_proposal_revision") == [
        "service_order_id",
        "revision_no",
    ]


def test_check_constraints_for_actor_ownership_and_approval_targets() -> None:
    tables = Base.metadata.tables

    approval_checks = {
        c.name: str(c.sqltext)
        for c in tables["approvals"].constraints
        if c.__class__.__name__ == "CheckConstraint"
    }
    assert "ck_approvals_exactly_one_actor" in approval_checks
    assert "actor_user_id IS NOT NULL AND actor_customer_id IS NULL" in approval_checks["ck_approvals_exactly_one_actor"]
    assert "ck_approvals_target_type" in approval_checks
    assert "PROPOSAL_MANAGER" in approval_checks["ck_approvals_target_type"]
    assert "TASK_COMPLETION" in approval_checks["ck_approvals_target_type"]

    chat_checks = {
        c.name: str(c.sqltext)
        for c in tables["chat_sessions"].constraints
        if c.__class__.__name__ == "CheckConstraint"
    }
    assert "ck_chat_sessions_exactly_one_owner" in chat_checks
    assert "owner_customer_id IS NOT NULL AND owner_user_id IS NULL" in chat_checks["ck_chat_sessions_exactly_one_owner"]
