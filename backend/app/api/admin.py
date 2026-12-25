"""Database-backed Admin Portal, Staff Management, and RBAC API."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.permissions import ROLE_PERMISSIONS, AuthenticatedActor, require_permission
from app.core.security import decrypt_rsa_oaep, hash_password
from app.db.models import User, UserInvitation
from app.db.session import get_session

router = APIRouter(prefix="/api/admin", tags=["admin"])

STAFF_ROLES = [r for r in ROLE_PERMISSIONS if r != "CUSTOMER"]


def _normalize_role_code(raw_role: str | None) -> str:
    val = str(raw_role or "").strip()
    if val.lower().startswith("role_"):
        val = val[5:]
    normalized = val.upper()
    if normalized == "MANAGER":
        normalized = "SERVICE_MANAGER"
    if normalized not in STAFF_ROLES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported staff role '{raw_role}'. Valid roles: {', '.join(STAFF_ROLES)}.",
        )
    return normalized


def _serialize_admin_user(u: User) -> dict[str, Any]:
    return {
        "id": str(u.id),
        "email": u.email,
        "username": u.username or u.email.split("@")[0],
        "fullName": u.name,
        "phone": u.phone or "",
        "status": "ACTIVE" if u.is_active else "INACTIVE",
        "branchId": "branch_main",
        "branchName": "Metro Ford Main Workshop",
        "employeeCode": u.display_code,
        "department": "Workshop" if u.role == "TECHNICIAN" else "Operations",
        "designation": u.role.replace("_", " ").title(),
        "roles": [
            {
                "id": f"role_{u.role.lower()}",
                "code": u.role,
                "name": u.role.replace("_", " ").title(),
            }
        ],
    }


@router.get("/dashboard")
def admin_dash(
    _actor: AuthenticatedActor = Depends(require_permission("users.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    total = int(session.scalar(select(func.count(User.id))) or 0)
    active = int(session.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0)
    return {
        "data": {
            "metrics": {
                "totalEmployees": total,
                "activeEmployees": active,
                "inactiveEmployees": max(0, total - active),
                "rolesCount": len(STAFF_ROLES),
                "branchesCount": 1,
            },
            "recentRoleChanges": [],
            "recentActivities": [],
        }
    }


@router.get("/users")
def admin_users(
    _actor: AuthenticatedActor = Depends(require_permission("users.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    users = list(session.scalars(select(User).order_by(User.name.asc())).all())
    return {"data": [_serialize_admin_user(u) for u in users]}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("users.create")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    full_name = str(payload.get("fullName") or payload.get("name") or "").strip()
    raw_email = payload.get("email")
    raw_password_input = payload.get("initialPassword") or payload.get("password")
    if payload.get("encrypted_email"):
        try:
            raw_email = decrypt_rsa_oaep(str(payload["encrypted_email"]))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid encrypted email.") from exc
    if payload.get("encrypted_password"):
        try:
            raw_password_input = decrypt_rsa_oaep(str(payload["encrypted_password"]))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid encrypted password.") from exc

    email = str(raw_email or "").strip().lower()
    phone = str(payload.get("phone") or "").strip() or None
    username = str(payload.get("username") or "").strip().lower() or None
    if not full_name or not email:
        raise HTTPException(status_code=422, detail="fullName and email are required.")

    role_code = _normalize_role_code(payload.get("roleId") or payload.get("role"))
    status_val = str(payload.get("status") or "ACTIVE").upper()
    raw_password = str(raw_password_input or "").strip()

    if status_val == "ACTIVE" and len(raw_password) < 6:
        raise HTTPException(
            status_code=422,
            detail="initialPassword (at least 6 characters) is required for ACTIVE staff.",
        )

    existing_email = session.scalar(select(User).where(func.lower(User.email) == email))
    if existing_email is not None:
        raise HTTPException(status_code=409, detail="A staff member with this email already exists.")

    resolved_username = username or email.split("@")[0]
    existing_username = session.scalar(
        select(User).where(func.lower(User.username) == resolved_username)
    )
    if existing_username is not None:
        resolved_username = f"{resolved_username}_{secrets.token_hex(2)}"

    skills = payload.get("skills")
    if role_code == "TECHNICIAN" and not skills:
        skills = ["general_service"]

    user = User(
        name=full_name,
        email=email,
        username=resolved_username,
        phone=phone,
        password_hash=hash_password(raw_password or secrets.token_urlsafe(16)),
        role=role_code,
        role_group=str(payload.get("roleGroup") or ("GENERAL" if role_code == "TECHNICIAN" else "")) or None,
        bay_number=str(payload.get("bayNumber") or "") or None,
        skills=list(skills) if isinstance(skills, list) else None,
        is_active=(status_val == "ACTIVE"),
    )
    session.add(user)
    session.flush()

    invitation_token: str | None = None
    if status_val == "INVITED":
        invitation_token = secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(invitation_token.encode("utf-8")).hexdigest()
        session.add(
            UserInvitation(
                email=email,
                full_name=full_name,
                role=role_code,
                token_hash=token_hash,
                expires_at=datetime.now(UTC).replace(tzinfo=None) + timedelta(days=7),
                created_by_user_id=actor.id,
            )
        )

    session.commit()
    session.refresh(user)
    data = _serialize_admin_user(user)
    if invitation_token:
        data["invitationToken"] = invitation_token
    return {"data": data}


@router.put("/users/{user_id}/roles")
def admin_change_role(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("users.assign_role")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Staff user not found.")

    next_role = _normalize_role_code(payload.get("roleId") or payload.get("role"))
    if user.id == actor.id and next_role != "ADMIN":
        raise HTTPException(
            status_code=409,
            detail="Admins cannot remove their own ADMIN role.",
        )

    user.role = next_role
    if next_role == "TECHNICIAN" and not user.skills:
        user.skills = ["general_service"]
        if not user.role_group:
            user.role_group = "GENERAL"

    session.commit()
    session.refresh(user)
    return {"data": _serialize_admin_user(user)}


@router.patch("/users/{user_id}/status")
def admin_toggle_status(
    user_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("users.deactivate")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Staff user not found.")

    next_status = str(payload.get("status") or "").upper()
    if next_status not in ("ACTIVE", "INACTIVE"):
        raise HTTPException(status_code=422, detail="status must be ACTIVE or INACTIVE.")
    if user.id == actor.id and next_status == "INACTIVE":
        raise HTTPException(status_code=409, detail="Admins cannot deactivate their own account.")

    user.is_active = next_status == "ACTIVE"
    session.commit()
    session.refresh(user)
    return {"data": _serialize_admin_user(user)}


@router.get("/roles")
def admin_roles(
    _actor: AuthenticatedActor = Depends(require_permission("roles.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    users = list(session.scalars(select(User)).all())
    counts: dict[str, int] = {}
    for u in users:
        counts[u.role] = counts.get(u.role, 0) + 1

    roles_data = [
        {
            "id": f"role_{code.lower()}",
            "code": code,
            "name": code.replace("_", " ").title(),
            "description": f"Built-in {code.replace('_', ' ').lower()} role",
            "isSystem": True,
            "isActive": True,
            "permissionCount": len(ROLE_PERMISSIONS[code]),
            "employeeCount": counts.get(code, 0),
        }
        for code in STAFF_ROLES
    ]
    return {"data": roles_data}


@router.get("/permissions")
def admin_perms(
    _actor: AuthenticatedActor = Depends(require_permission("roles.view")),
) -> dict[str, Any]:
    seen: dict[str, dict[str, str]] = {}
    for code_list in ROLE_PERMISSIONS.values():
        for perm in code_list:
            if perm not in seen:
                module, _, action = perm.partition(".")
                seen[perm] = {
                    "id": perm,
                    "code": perm,
                    "module": module,
                    "action": action or perm,
                    "description": f"{module.title()} {action.replace('_', ' ')}",
                }
    return {"data": sorted(seen.values(), key=lambda item: item["code"])}


@router.get("/roles/{role_id}/permissions")
def admin_role_perms(
    role_id: str,
    _actor: AuthenticatedActor = Depends(require_permission("roles.view")),
) -> dict[str, Any]:
    role_code = _normalize_role_code(role_id)
    return {"data": ROLE_PERMISSIONS[role_code]}


@router.get("/branches")
def admin_branches(
    _actor: AuthenticatedActor = Depends(require_permission("branches.view")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    total = int(session.scalar(select(func.count(User.id))) or 0)
    return {
        "data": [
            {
                "id": "branch_main",
                "code": "MFS-MAIN",
                "name": "Metro Ford Main Workshop",
                "city": "Mumbai",
                "address": "Plot 14, Industrial Estate",
                "phone": "+91 22 4000 1000",
                "is_active": 1,
                "general_daily_capacity": settings.general_service_daily_capacity,
                "repair_daily_capacity": settings.repair_daily_capacity,
                "booking_window_days": settings.booking_window_days,
                "employee_count": total,
            }
        ]
    }


@router.get("/audit-logs")
def admin_audit(
    _actor: AuthenticatedActor = Depends(require_permission("audit_logs.view")),
) -> dict[str, Any]:
    return {"data": []}
