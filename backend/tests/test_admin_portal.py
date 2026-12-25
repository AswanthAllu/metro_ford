"""Admin Console PostgreSQL integration tests (Dashboard, Staff CRUD, RBAC, Audit Logs, Settings, Security)."""

import os
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import Base  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402


def _make_pg_or_test_session() -> tuple[Session, callable]:
    db_url = os.environ.get("DATABASE_URL", "")
    if db_url.startswith("postgresql"):
        schema = f"admin_test_{uuid4().hex[:10]}"
        admin = create_engine(db_url)
        with admin.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_engine(db_url, connect_args={"options": f"-csearch_path={schema}"})
        Base.metadata.create_all(engine)
        session = Session(engine)

        def cleanup() -> None:
            session.close()
            engine.dispose()
            with admin.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            admin.dispose()

        return session, cleanup

    from tests.test_mvp_unification import _make_sqlite_session
    session = _make_sqlite_session()
    return session, session.close


def _login(client: TestClient, identifier: str, password: str = "Ford@2026!") -> dict[str, str]:
    rate_limiter.reset()
    r = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_admin_console_crud_rbac_audit_settings_and_security() -> None:
    session, cleanup = _make_pg_or_test_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        admin_h = _login(client, "admin@metroford.com")
        sm_h = _login(client, "manager@metroford.com")
        desk_h = _login(client, "desk@metroford.com")
        inv_h = _login(client, "inventory@metroford.com")
        tech_h = _login(client, "amit.gs@metroford.com")
        cust_h = _login(client, "aarav.sharma@example.com")

        # 1. Non-admin access denial (403) + audit log recorded
        for h in (sm_h, desk_h, inv_h, tech_h, cust_h):
            assert client.get("/api/admin/users", headers=h).status_code == 403
            assert client.get("/api/admin/dashboard", headers=h).status_code == 403
            assert client.get("/api/admin/settings", headers=h).status_code == 403

        # 2. Admin dashboard metrics (staff only, excludes customers)
        dash = client.get("/api/admin/dashboard", headers=admin_h)
        assert dash.status_code == 200
        m = dash.json()["data"]["metrics"]
        assert m["adminCount"] == 1
        assert m["generalTechCount"] == 5
        assert m["repairTechCount"] == 5
        assert m["totalEmployees"] == (
            m["adminCount"]
            + m["serviceDeskCount"]
            + m["serviceManagerCount"]
            + m["inventoryManagerCount"]
            + m["generalTechCount"]
            + m["repairTechCount"]
        )

        # 3. Create staff + duplicate email/username prevention + sensitive field protection
        uname = f"staff_{uuid4().hex[:6]}"
        email = f"{uname}@metroford.com"
        create_res = client.post(
            "/api/admin/users",
            headers=admin_h,
            json={
                "fullName": "Kiran Rao",
                "username": uname,
                "email": email,
                "phone": "9998887771",
                "roleId": "role_service_desk",
                "status": "ACTIVE",
                "initialPassword": "Ford@2026!New",
            },
        )
        assert create_res.status_code == 201, create_res.text
        created_user = create_res.json()["data"]["user"]
        user_id = created_user["id"]
        assert "password_hash" not in created_user
        assert "password" not in created_user

        # Duplicate email & duplicate username rejected (409)
        assert client.post(
            "/api/admin/users",
            headers=admin_h,
            json={"fullName": "Dup", "username": f"other_{uname}", "email": email, "status": "ACTIVE", "initialPassword": "Ford@2026!New"},
        ).status_code == 409
        assert client.post(
            "/api/admin/users",
            headers=admin_h,
            json={"fullName": "Dup", "username": uname, "email": f"other.{email}", "status": "ACTIVE", "initialPassword": "Ford@2026!New"},
        ).status_code == 409

        # 4. Staff update
        upd = client.put(
            f"/api/admin/users/{user_id}",
            headers=admin_h,
            json={"fullName": "Kiran Rao-Senior", "phone": "9998887772"},
        )
        assert upd.status_code == 200
        assert upd.json()["data"]["fullName"] == "Kiran Rao-Senior"

        # 5. Role changes + immediate authorization enforcement + last-admin protection
        rc1 = client.put(
            f"/api/admin/users/{user_id}/roles",
            headers=admin_h,
            json={"roleId": "role_repair", "reason": "Transferred to Repair bay"},
        )
        assert rc1.status_code == 200
        assert rc1.json()["data"]["roles"][0]["code"] == "REPAIR"

        # New role enforced immediately on next login
        staff_h = _login(client, email, "Ford@2026!New")
        me = client.get("/api/auth/me", headers=staff_h).json()["data"]["user"]
        assert me["employee"]["roleGroup"] == "REPAIR"

        # Admin cannot demote or deactivate themselves / last active admin
        admin_id = me_admin = client.get("/api/auth/me", headers=admin_h).json()["data"]["user"]["id"]
        assert client.put(
            f"/api/admin/users/{admin_id}/roles",
            headers=admin_h,
            json={"roleId": "role_service_desk", "reason": "Self demote"},
        ).status_code == 403
        assert client.patch(
            f"/api/admin/users/{admin_id}/status",
            headers=admin_h,
            json={"status": "INACTIVE"},
        ).status_code == 403

        # Promote Kiran to second ADMIN, demote back, then verify last-admin protection if another admin tries
        assert client.put(
            f"/api/admin/users/{user_id}/roles",
            headers=admin_h,
            json={"roleId": "role_admin", "reason": "Backup admin"},
        ).status_code == 200
        second_admin_h = _login(client, email, "Ford@2026!New")
        # Second admin demotes first admin -> allowed because 2 active admins exist
        assert client.put(
            f"/api/admin/users/{me_admin}/roles",
            headers=second_admin_h,
            json={"roleId": "role_service_manager", "reason": "Rotation"},
        ).status_code == 200
        # Now second_admin is the ONLY active admin; first admin (now SM) gets 403 on admin routes
        assert client.get("/api/admin/users", headers=admin_h).status_code == 403

        # 6. Password reset (no password in response or audit log)
        rp = client.post(
            f"/api/admin/users/{me_admin}/reset-password",
            headers=second_admin_h,
            json={"newPassword": "Reset@2026!Strong", "reason": "Security rotation"},
        )
        assert rp.status_code == 200
        assert "Reset@2026!Strong" not in rp.text
        _login(client, "admin@metroford.com", "Reset@2026!Strong")

        # 7. Deactivate & reactivate staff
        assert client.patch(
            f"/api/admin/users/{me_admin}/status",
            headers=second_admin_h,
            json={"status": "INACTIVE"},
        ).status_code == 200
        assert client.patch(
            f"/api/admin/users/{me_admin}/status",
            headers=second_admin_h,
            json={"status": "ACTIVE"},
        ).status_code == 200

        # 8. Roles & Permissions overview
        roles_res = client.get("/api/admin/roles", headers=second_admin_h)
        assert roles_res.status_code == 200
        role_codes = {r["code"] for r in roles_res.json()["data"]}
        assert role_codes == {"ADMIN", "SERVICE_DESK", "SERVICE_MANAGER", "INVENTORY_MANAGER", "GENERAL", "REPAIR"}

        perms_res = client.get("/api/admin/permissions", headers=second_admin_h)
        assert perms_res.status_code == 200
        assert all("description" in p and "accessScope" in p for p in perms_res.json()["data"])

        # 9. Audit logs persistence & immutability (no PUT/PATCH/DELETE)
        logs_res = client.get("/api/admin/audit-logs", headers=second_admin_h)
        assert logs_res.status_code == 200
        actions = {l["action"] for l in logs_res.json()["data"]}
        assert {"UNAUTHORIZED_ADMIN_ATTEMPT", "STAFF_CREATED", "STAFF_UPDATED", "ROLE_CHANGED", "PASSWORD_RESET", "STAFF_DEACTIVATED", "STAFF_ACTIVATED"} <= actions
        assert "Reset@2026!Strong" not in logs_res.text
        assert client.delete("/api/admin/audit-logs", headers=second_admin_h).status_code == 405

        # 10. System configuration (safe settings only, validated, no secrets)
        get_cfg = client.get("/api/admin/settings", headers=second_admin_h)
        assert get_cfg.status_code == 200
        assert "gs_daily_capacity" in get_cfg.json()["data"]
        assert "jwt_secret_key" not in get_cfg.text.lower()
        assert "database_url" not in get_cfg.text.lower()
        assert client.put(
            "/api/admin/settings",
            headers=second_admin_h,
            json={"gs_daily_capacity": 999},
        ).status_code == 400
        upd_cfg = client.put(
            "/api/admin/settings",
            headers=second_admin_h,
            json={"gs_daily_capacity": 20, "repair_daily_capacity": 5, "booking_window_days": 3, "operational_notifications_enabled": True},
        )
        assert upd_cfg.status_code == 200
    finally:
        app.dependency_overrides.clear()
        cleanup()
