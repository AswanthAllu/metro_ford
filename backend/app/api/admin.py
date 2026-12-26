"""PostgreSQL-backed Admin Portal, Staff RBAC, Audit Logs, and System Settings API."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
import secrets
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.permissions import (
    ROLE_PERMISSIONS,
    AuthenticatedActor,
    get_current_actor,
    get_permissions_for_role,
)
from app.core.security import decrypt_rsa_oaep, hash_password
from app.db.models import AuditLog, SystemSetting, User, UserInvitation
from app.db.session import get_session
from app.services.auth import validate_password_strength

router = APIRouter(prefix="/api/admin", tags=["admin"])

_STAFF_ROLES: dict[str, dict[str, str]] = {
    "ADMIN": {"name": "Administrator", "desc": "Full dealership administration, staff RBAC, audit logs, and system settings", "scope": "DEALERSHIP"},
    "SERVICE_DESK": {"name": "Service Desk", "desc": "Customer/vehicle registration, bookings, and reception check-in", "scope": "DEALERSHIP"},
    "SERVICE_MANAGER": {"name": "Service Manager", "desc": "Workshop inspections, repair proposals, technician assignment, and service completion", "scope": "DEALERSHIP"},
    "INVENTORY_MANAGER": {"name": "Inventory Manager", "desc": "Parts catalogue, stock receipts/adjustments, and parts request approvals", "scope": "DEALERSHIP"},
    "GENERAL": {"name": "Technician (General Service)", "desc": "Assigned general service jobs, checklists, and parts requests", "scope": "ASSIGNED_ONLY"},
    "REPAIR": {"name": "Technician (Repair)", "desc": "Assigned repair jobs, parts requests, and parts consumption", "scope": "ASSIGNED_ONLY"},
}

_PERMISSION_META: dict[str, tuple[str, str]] = {
    "booking.view": ("View service bookings and daily capacity", "DEALERSHIP"),
    "booking.create": ("Create service bookings within booking window", "DEALERSHIP"),
    "booking.update": ("Reschedule or update bookings", "DEALERSHIP"),
    "booking.approve": ("Approve booking requests", "DEALERSHIP"),
    "booking.reject": ("Reject booking requests", "DEALERSHIP"),
    "booking.cancel": ("Cancel eligible bookings", "DEALERSHIP"),
    "customer.view": ("View customer profiles", "DEALERSHIP"),
    "customer.create": ("Register new customers", "DEALERSHIP"),
    "customer.update": ("Update customer contact details", "DEALERSHIP"),
    "vehicle.view": ("View registered Ford vehicles", "DEALERSHIP"),
    "vehicle.create": ("Register Ford vehicles", "DEALERSHIP"),
    "vehicle.update": ("Update vehicle profile and odometer", "DEALERSHIP"),
    "workshop.view": ("View workshop service orders and status", "ASSIGNED_OR_DEALERSHIP"),
    "workshop.check_in": ("Perform reception check-in for confirmed bookings", "DEALERSHIP"),
    "workshop.inspect": ("Record vehicle inspection findings", "DEALERSHIP"),
    "workshop.assign": ("Assign qualified technicians to tasks", "DEALERSHIP"),
    "workshop.approve_repair_plan": ("Create, approve, or reject repair proposals and conversions", "DEALERSHIP"),
    "workshop.reject_repair_plan": ("Reject repair proposals", "DEALERSHIP"),
    "workshop.execute": ("Execute assigned tasks, checklists, and parts consumption", "ASSIGNED_ONLY"),
    "workshop.complete": ("Review submitted tasks and complete service orders", "DEALERSHIP"),
    "inventory.view": ("View spare parts catalogue and stock", "DEALERSHIP"),
    "inventory.create": ("Add new parts to catalogue", "DEALERSHIP"),
    "inventory.update": ("Edit part catalogue details", "DEALERSHIP"),
    "inventory.adjust_stock": ("Adjust physical stock quantities with reason", "DEALERSHIP"),
    "inventory.request_parts": ("Request parts for assigned workshop tasks", "ASSIGNED_ONLY"),
    "inventory.approve_request": ("Approve or reject technician parts requests", "DEALERSHIP"),
    "inventory.view_movements": ("View stock movement ledger", "DEALERSHIP"),
    "users.view": ("View staff accounts", "ADMIN_ONLY"),
    "users.create": ("Create or invite staff accounts", "ADMIN_ONLY"),
    "users.update": ("Edit staff account details and reset passwords", "ADMIN_ONLY"),
    "users.deactivate": ("Activate or deactivate staff accounts", "ADMIN_ONLY"),
    "users.assign_role": ("Assign or change staff roles", "ADMIN_ONLY"),
    "roles.view": ("View dealership roles and permissions", "ADMIN_ONLY"),
    "roles.create": ("Create roles (disabled for system roles)", "ADMIN_ONLY"),
    "roles.update": ("Update roles (disabled for system roles)", "ADMIN_ONLY"),
    "roles.assign_permissions": ("Manage permission mappings", "ADMIN_ONLY"),
    "branches.view": ("View dealership branch configuration", "ADMIN_ONLY"),
    "branches.create": ("Create branches", "ADMIN_ONLY"),
    "branches.update": ("Update branches", "ADMIN_ONLY"),
    "reports.view": ("View operational dashboards and reports", "DEALERSHIP"),
    "audit_logs.view": ("View immutable administrative audit logs", "ADMIN_ONLY"),
    "assistant.use": ("Use role-appropriate AI assistant", "DEALERSHIP"),
    "chat.staff": ("Participate in internal staff chat", "DEALERSHIP"),
}

_ALL_PERMS = sorted({perm for perms in ROLE_PERMISSIONS.values() for perm in perms})


def _acquire_admin_mutation_lock(session: Session) -> None:
    bind = session.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(900001)"))


def _now_naive() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _record_audit(
    session: Session,
    *,
    actor: AuthenticatedActor | None,
    action: str,
    target_type: str,
    target_id: str,
    reason: str | None = None,
    before_json: Any = None,
    after_json: Any = None,
) -> None:
    session.add(
        AuditLog(
            actor_user_id=actor.id if actor and actor.account_type == "STAFF" else None,
            actor_name=actor.full_name if actor else "System",
            actor_email=actor.email if actor else None,
            action=action,
            target_type=target_type,
            target_id=target_id,
            reason=reason,
            before_json=before_json,
            after_json=after_json,
            created_at=_now_naive(),
        )
    )


def _require_admin(
    actor: AuthenticatedActor = Depends(get_current_actor),
    session: Session = Depends(get_session),
) -> AuthenticatedActor:
    if actor.role != "ADMIN":
        _record_audit(
            session,
            actor=actor,
            action="UNAUTHORIZED_ADMIN_ATTEMPT",
            target_type="ADMIN_API",
            target_id=actor.role,
            reason="Non-admin user attempted to access an Admin endpoint.",
        )
        session.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator role required.",
        )
    return actor


def _effective_role_code(u: User) -> str:
    raw = u.role.upper()
    if raw == "TECHNICIAN":
        return "REPAIR" if (u.role_group or "").upper() == "REPAIR" else "GENERAL"
    if raw == "SERVICE_DESK_EXECUTIVE":
        return "SERVICE_DESK"
    return raw


def _serialize_admin_user(u: User) -> dict[str, Any]:
    eff_code = _effective_role_code(u)
    role_meta = _STAFF_ROLES.get(eff_code, {"name": eff_code.replace("_", " ").title()})
    return {
        "id": str(u.id),
        "email": u.email,
        "username": u.username or u.email.split("@")[0],
        "fullName": u.name,
        "phone": u.phone or "",
        "status": "ACTIVE" if u.is_active else "INACTIVE",
        "branchId": "branch_main",
        "branchName": "Metro Ford – Main Station",
        "employeeCode": u.display_code,
        "department": "Workshop" if u.role.upper() == "TECHNICIAN" else "Dealership",
        "designation": role_meta["name"],
        "roleGroup": u.role_group,
        "bayNumber": u.bay_number,
        "skills": list(u.skills or []),
        "createdAt": u.created_at.isoformat() if u.created_at else None,
        "updatedAt": u.updated_at.isoformat() if u.updated_at else None,
        "lastLoginAt": u.last_login_at.isoformat() if u.last_login_at else None,
        "roles": [
            {
                "id": f"role_{eff_code.lower()}",
                "code": eff_code,
                "name": role_meta["name"],
            }
        ],
    }


def _parse_role_input(role_id: str) -> tuple[str, str | None]:
    code = role_id.strip().replace("role_", "").upper()
    if code == "GENERAL":
        return "TECHNICIAN", "GENERAL"
    if code == "REPAIR":
        return "TECHNICIAN", "REPAIR"
    if code in ("ADMIN", "SERVICE_DESK", "SERVICE_MANAGER", "INVENTORY_MANAGER"):
        return code, None
    raise HTTPException(status_code=400, detail=f"Invalid staff role: {code}")


def _serialize_audit_log(log: AuditLog) -> dict[str, Any]:
    return {
        "id": str(log.id),
        "actor_user_id": str(log.actor_user_id) if log.actor_user_id else None,
        "actor_name": log.actor_name or "System",
        "actor_email": log.actor_email or "",
        "action": log.action,
        "target_type": log.target_type,
        "target_id": log.target_id,
        "reason": log.reason,
        "before_json": log.before_json,
        "after_json": log.after_json,
        "created_at": log.created_at.isoformat(),
    }


@router.get("/dashboard")
def admin_dashboard(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    users = session.scalars(select(User)).all()
    total = len(users)
    active = sum(1 for u in users if u.is_active)
    role_counts = {code: 0 for code in _STAFF_ROLES}
    for u in users:
        eff = _effective_role_code(u)
        if eff in role_counts:
            role_counts[eff] += 1

    pending_invites = int(
        session.scalar(
            select(func.count(UserInvitation.id)).where(UserInvitation.used_at.is_(None))
        )
        or 0
    )
    recent_logs = session.scalars(
        select(AuditLog).order_by(AuditLog.created_at.desc()).limit(25)
    ).all()
    recent_role_changes = [
        _serialize_audit_log(l) for l in recent_logs if l.action == "ROLE_CHANGED"
    ][:10]
    security_alerts = [
        _serialize_audit_log(l)
        for l in recent_logs
        if l.action in ("UNAUTHORIZED_ADMIN_ATTEMPT", "PASSWORD_RESET", "STAFF_DEACTIVATED")
    ][:10]

    return {
        "data": {
            "metrics": {
                "totalEmployees": total,
                "activeEmployees": active,
                "inactiveEmployees": max(0, total - active),
                "serviceDeskCount": role_counts["SERVICE_DESK"],
                "serviceManagerCount": role_counts["SERVICE_MANAGER"],
                "inventoryManagerCount": role_counts["INVENTORY_MANAGER"],
                "generalTechCount": role_counts["GENERAL"],
                "repairTechCount": role_counts["REPAIR"],
                "adminCount": role_counts["ADMIN"],
                "totalRoles": len(_STAFF_ROLES),
                "totalBranches": 1,
                "pendingInvitations": pending_invites,
            },
            "recentRoleChanges": recent_role_changes,
            "recentActivities": [_serialize_audit_log(l) for l in recent_logs[:10]],
            "securityAlerts": security_alerts,
        }
    }


@router.get("/users")
def admin_list_users(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    users = session.scalars(select(User).order_by(User.name.asc())).all()
    return {"data": [_serialize_admin_user(u) for u in users]}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    full_name = str(payload.get("fullName") or "").strip()
    raw_email = payload.get("email")
    if payload.get("encrypted_email"):
        try:
            raw_email = decrypt_rsa_oaep(str(payload["encrypted_email"]))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid encrypted_email payload.") from exc
    email = str(raw_email or "").strip().lower()
    username = str(payload.get("username") or (email.split("@")[0] if email else "")).strip().lower()
    if not full_name or not email or not username:
        raise HTTPException(status_code=400, detail="fullName, email, and username are required.")

    if session.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(status_code=409, detail="Email is already registered.")
    if session.scalar(select(User).where(User.username == username)) is not None:
        raise HTTPException(status_code=409, detail="Username is already taken.")

    db_role, role_group = _parse_role_input(str(payload.get("roleId") or "role_service_desk"))
    req_status = str(payload.get("status") or "INVITED").upper()
    now = _now_naive()

    if req_status == "INVITED":
        raw_token = secrets.token_urlsafe(24)
        inv = UserInvitation(
            email=email,
            full_name=full_name,
            role=db_role,
            token_hash=sha256(raw_token.encode("utf-8")).hexdigest(),
            expires_at=now + timedelta(days=7),
            created_by_user_id=actor.id,
        )
        session.add(inv)
        _record_audit(
            session,
            actor=actor,
            action="STAFF_INVITED",
            target_type="USER_INVITATION",
            target_id=email,
            after_json={"email": email, "role": db_role, "role_group": role_group},
        )
        session.commit()
        return {"data": {"invitationToken": raw_token, "email": email, "role": db_role}}

    raw_pwd = payload.get("initialPassword") or payload.get("password")
    if payload.get("encrypted_password"):
        try:
            raw_pwd = decrypt_rsa_oaep(str(payload["encrypted_password"]))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid encrypted_password payload.") from exc
    init_pwd = str(raw_pwd or "").strip()
    if not init_pwd:
        init_pwd = "Ford@2026!"
    validate_password_strength(init_pwd)

    user = User(
        name=full_name,
        email=email,
        username=username,
        phone=str(payload.get("phone") or "").strip() or None,
        password_hash=hash_password(init_pwd),
        role=db_role,
        role_group=role_group,
        bay_number=str(payload.get("bayNumber") or "").strip() or None,
        skills=list(payload.get("skills") or []) if db_role == "TECHNICIAN" else None,
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    session.add(user)
    session.flush()
    _record_audit(
        session,
        actor=actor,
        action="STAFF_CREATED",
        target_type="USER",
        target_id=str(user.id),
        after_json={"email": email, "username": username, "role": _effective_role_code(user)},
    )
    session.commit()
    session.refresh(user)
    return {"data": {"user": _serialize_admin_user(user)}}


@router.put("/users/{user_id}")
def admin_update_user(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    before = {
        "fullName": user.name,
        "username": user.username,
        "phone": user.phone,
        "bayNumber": user.bay_number,
    }

    if "fullName" in payload:
        name = str(payload["fullName"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="fullName cannot be empty.")
        user.name = name

    if "username" in payload:
        uname = str(payload["username"] or "").strip().lower()
        if not uname:
            raise HTTPException(status_code=400, detail="username cannot be empty.")
        if session.scalar(select(User).where(User.username == uname, User.id != user_id)) is not None:
            raise HTTPException(status_code=409, detail="Username is already taken.")
        user.username = uname

    if "phone" in payload:
        user.phone = str(payload["phone"] or "").strip() or None
    if "bayNumber" in payload:
        user.bay_number = str(payload["bayNumber"] or "").strip() or None
    if "skills" in payload and user.role.upper() == "TECHNICIAN":
        user.skills = list(payload["skills"] or [])

    user.updated_at = _now_naive()
    after = {
        "fullName": user.name,
        "username": user.username,
        "phone": user.phone,
        "bayNumber": user.bay_number,
    }
    _record_audit(
        session,
        actor=actor,
        action="STAFF_UPDATED",
        target_type="USER",
        target_id=str(user.id),
        before_json=before,
        after_json=after,
    )
    session.commit()
    session.refresh(user)
    return {"data": _serialize_admin_user(user)}


@router.put("/users/{user_id}/roles")
def admin_change_role(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if user_id == actor.id:
        raise HTTPException(status_code=403, detail="Employees cannot change their own role.")

    _acquire_admin_mutation_lock(session)
    user = session.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    next_db_role, next_role_group = _parse_role_input(str(payload.get("roleId") or ""))
    prev_eff = _effective_role_code(user)

    if user.role.upper() == "ADMIN" and next_db_role != "ADMIN":
        admin_count = int(
            session.scalar(
                select(func.count(User.id)).where(
                    User.role == "ADMIN", User.is_active.is_(True)
                )
            )
            or 0
        )
        if admin_count <= 1:
            raise HTTPException(
                status_code=409,
                detail="Cannot demote the last active administrator.",
            )

    user.role = next_db_role
    user.role_group = next_role_group
    user.updated_at = _now_naive()
    next_eff = _effective_role_code(user)

    _record_audit(
        session,
        actor=actor,
        action="ROLE_CHANGED",
        target_type="USER",
        target_id=str(user.id),
        reason=str(payload.get("reason") or "").strip() or None,
        before_json={"role": prev_eff},
        after_json={"role": next_eff},
    )
    session.commit()
    session.refresh(user)
    return {"data": _serialize_admin_user(user)}


@router.patch("/users/{user_id}/status")
def admin_toggle_status(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if user_id == actor.id:
        raise HTTPException(status_code=403, detail="Cannot deactivate your own account.")

    _acquire_admin_mutation_lock(session)
    user = session.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    next_active = str(payload.get("status") or "").upper() == "ACTIVE"
    if not next_active and user.role.upper() == "ADMIN" and user.is_active:
        admin_count = int(
            session.scalar(
                select(func.count(User.id)).where(
                    User.role == "ADMIN", User.is_active.is_(True)
                )
            )
            or 0
        )
        if admin_count <= 1:
            raise HTTPException(
                status_code=409,
                detail="Cannot deactivate the last active administrator.",
            )

    prev_status = "ACTIVE" if user.is_active else "INACTIVE"
    user.is_active = next_active
    user.updated_at = _now_naive()
    next_status = "ACTIVE" if next_active else "INACTIVE"

    _record_audit(
        session,
        actor=actor,
        action="STAFF_ACTIVATED" if next_active else "STAFF_DEACTIVATED",
        target_type="USER",
        target_id=str(user.id),
        before_json={"status": prev_status},
        after_json={"status": next_status},
    )
    session.commit()
    session.refresh(user)
    return {"data": _serialize_admin_user(user)}


@router.post("/users/{user_id}/reset-password")
def admin_reset_password(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    new_password = str(payload.get("newPassword") or "").strip()
    validate_password_strength(new_password)

    user.password_hash = hash_password(new_password)
    user.updated_at = _now_naive()
    _record_audit(
        session,
        actor=actor,
        action="PASSWORD_RESET",
        target_type="USER",
        target_id=str(user.id),
        reason=str(payload.get("reason") or "Admin password reset").strip(),
    )
    session.commit()
    return {"data": {"userId": str(user.id), "reset": True}}


@router.get("/roles")
def admin_roles(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    users = session.scalars(select(User)).all()
    counts: dict[str, int] = {code: 0 for code in _STAFF_ROLES}
    for u in users:
        eff = _effective_role_code(u)
        if eff in counts:
            counts[eff] += 1
    return {
        "data": [
            {
                "id": f"role_{code.lower()}",
                "code": code,
                "name": meta["name"],
                "description": meta["desc"],
                "accessScope": meta["scope"],
                "isSystem": True,
                "isActive": True,
                "permissionCount": len(
                    get_permissions_for_role("TECHNICIAN" if code in ("GENERAL", "REPAIR") else code)
                ),
                "employeeCount": counts.get(code, 0),
            }
            for code, meta in _STAFF_ROLES.items()
        ]
    }


@router.get("/permissions")
def admin_permissions(
    _actor: AuthenticatedActor = Depends(_require_admin),
) -> dict[str, Any]:
    return {
        "data": [
            {
                "id": p,
                "code": p,
                "module": p.split(".")[0],
                "action": p.split(".")[1] if "." in p else "view",
                "description": _PERMISSION_META.get(p, (p, "DEALERSHIP"))[0],
                "accessScope": _PERMISSION_META.get(p, (p, "DEALERSHIP"))[1],
                "enabled": True,
            }
            for p in _ALL_PERMS
        ]
    }


@router.get("/roles/{role_id}/permissions")
def admin_role_permissions(
    role_id: str,
    _actor: AuthenticatedActor = Depends(_require_admin),
) -> dict[str, Any]:
    code = role_id.replace("role_", "").upper()
    if code in ("GENERAL", "REPAIR"):
        code = "TECHNICIAN"
    return {"data": get_permissions_for_role(code)}


@router.get("/branches")
def admin_branches(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    emp_count = int(session.scalar(select(func.count(User.id))) or 0)
    return {
        "data": [
            {
                "id": "branch_main",
                "code": "MFS-CHN-01",
                "name": "Metro Ford – Main Station",
                "city": "Chennai",
                "address": "42 Anna Salai",
                "phone": "+91 44 2250 1000",
                "is_active": 1,
                "general_daily_capacity": 20,
                "repair_daily_capacity": 5,
                "booking_window_days": 3,
                "employee_count": emp_count,
            }
        ]
    }


@router.get("/audit-logs")
def admin_audit_logs(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    logs = session.scalars(
        select(AuditLog).order_by(AuditLog.created_at.desc()).limit(200)
    ).all()
    return {"data": [_serialize_audit_log(l) for l in logs]}


def _load_system_settings(session: Session, defaults: Settings) -> dict[str, Any]:
    rows = {
        row.key: row.value_json
        for row in session.scalars(select(SystemSetting)).all()
    }
    return {
        "gs_daily_capacity": int(rows.get("gs_daily_capacity", defaults.general_service_daily_capacity)),
        "repair_daily_capacity": int(rows.get("repair_daily_capacity", min(5, defaults.repair_daily_capacity))),
        "booking_window_days": int(rows.get("booking_window_days", defaults.booking_window_days)),
        "supported_repair_durations": list(rows.get("supported_repair_durations", [1, 2, 3])),
        "operational_notifications_enabled": bool(rows.get("operational_notifications_enabled", True)),
    }


@router.get("/settings")
def admin_get_settings(
    _actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
    defaults: Settings = Depends(get_settings),
) -> dict[str, Any]:
    return {"data": _load_system_settings(session, defaults)}


@router.put("/settings")
def admin_update_settings(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(_require_admin),
    session: Session = Depends(get_session),
    defaults: Settings = Depends(get_settings),
) -> dict[str, Any]:
    before = _load_system_settings(session, defaults)
    updates: dict[str, Any] = {}

    if "gs_daily_capacity" in payload:
        val = int(payload["gs_daily_capacity"])
        if not (1 <= val <= 50):
            raise HTTPException(status_code=400, detail="gs_daily_capacity must be between 1 and 50.")
        updates["gs_daily_capacity"] = val

    if "repair_daily_capacity" in payload:
        val = int(payload["repair_daily_capacity"])
        if not (1 <= val <= 20):
            raise HTTPException(status_code=400, detail="repair_daily_capacity must be between 1 and 20.")
        updates["repair_daily_capacity"] = val

    if "booking_window_days" in payload:
        val = int(payload["booking_window_days"])
        if not (1 <= val <= 14):
            raise HTTPException(status_code=400, detail="booking_window_days must be between 1 and 14.")
        updates["booking_window_days"] = val

    if "supported_repair_durations" in payload:
        durs = [int(x) for x in list(payload["supported_repair_durations"])]
        if not durs or any(x < 1 or x > 5 for x in durs):
            raise HTTPException(status_code=400, detail="supported_repair_durations must be integers in 1..5.")
        updates["supported_repair_durations"] = sorted(set(durs))

    if "operational_notifications_enabled" in payload:
        updates["operational_notifications_enabled"] = bool(payload["operational_notifications_enabled"])

    now = _now_naive()
    for k, v in updates.items():
        row = session.scalar(select(SystemSetting).where(SystemSetting.key == k))
        if row is None:
            session.add(SystemSetting(key=k, value_json=v, updated_by_user_id=actor.id, updated_at=now))
        else:
            row.value_json = v
            row.updated_by_user_id = actor.id
            row.updated_at = now

    session.flush()
    after = _load_system_settings(session, defaults)
    _record_audit(
        session,
        actor=actor,
        action="SYSTEM_CONFIG_UPDATED",
        target_type="SYSTEM_SETTINGS",
        target_id="dealership",
        before_json=before,
        after_json=after,
    )
    session.commit()
    return {"data": after}
