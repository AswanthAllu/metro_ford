"""In-memory Auth, Admin, and Dealer routes (zero SQLite) for local UI testing."""

import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response

from app.utils.security import generate_opaque_token, hash_password, hash_token, new_id, verify_password

SESSION_COOKIE_NAME = "mfs_session"

SYSTEM_PERMISSIONS = [
    ("booking.view", "booking", "view"), ("booking.create", "booking", "create"),
    ("booking.update", "booking", "update"), ("booking.approve", "booking", "approve"),
    ("booking.reject", "booking", "reject"), ("booking.cancel", "booking", "cancel"),
    ("customer.view", "customer", "view"), ("customer.create", "customer", "create"), ("customer.update", "customer", "update"),
    ("vehicle.view", "vehicle", "view"), ("vehicle.create", "vehicle", "create"), ("vehicle.update", "vehicle", "update"),
    ("workshop.view", "workshop", "view"), ("workshop.inspect", "workshop", "create"),
    ("workshop.assign", "workshop", "assign"), ("workshop.approve_repair_plan", "workshop", "approve"),
    ("workshop.reject_repair_plan", "workshop", "update"), ("workshop.execute", "workshop", "update"),
    ("workshop.complete", "workshop", "approve"),
    ("inventory.view", "inventory", "view"), ("inventory.create", "inventory", "create"),
    ("inventory.update", "inventory", "update"), ("inventory.adjust_stock", "inventory", "update"),
    ("inventory.request_parts", "inventory", "create"), ("inventory.approve_request", "inventory", "approve"),
    ("inventory.view_movements", "inventory", "view"),
    ("users.view", "users", "view"), ("users.create", "users", "create"),
    ("users.update", "users", "update"), ("users.deactivate", "users", "delete"), ("users.assign_role", "users", "assign"),
    ("roles.view", "roles", "view"), ("roles.create", "roles", "create"),
    ("roles.update", "roles", "update"), ("roles.assign_permissions", "roles", "assign"),
    ("branches.view", "branches", "view"), ("branches.create", "branches", "create"), ("branches.update", "branches", "update"),
    ("reports.view", "reports", "view"), ("audit_logs.view", "audit_logs", "view"), ("assistant.use", "assistant", "view"),
]

ROLE_PERMS: Dict[str, List[str]] = {
    "ADMIN": [p[0] for p in SYSTEM_PERMISSIONS],
    "SERVICE_MANAGER": [
        "booking.view", "booking.create", "booking.update", "booking.approve", "booking.reject", "booking.cancel",
        "customer.view", "vehicle.view", "workshop.view", "workshop.inspect", "workshop.assign",
        "workshop.approve_repair_plan", "workshop.reject_repair_plan", "workshop.complete",
        "inventory.view", "reports.view", "assistant.use",
    ],
    "INVENTORY_MANAGER": [
        "inventory.view", "inventory.create", "inventory.update", "inventory.adjust_stock",
        "inventory.approve_request", "inventory.view_movements", "reports.view", "assistant.use",
    ],
    "TECHNICIAN": [
        "workshop.view", "workshop.inspect", "workshop.execute", "vehicle.view",
        "inventory.view", "inventory.request_parts", "assistant.use",
    ],
    "SERVICE_DESK": [
        "booking.view", "booking.create", "booking.update", "booking.cancel",
        "customer.view", "customer.create", "customer.update", "vehicle.view",
        "vehicle.create", "vehicle.update", "workshop.view", "assistant.use",
    ],
    "CUSTOMER": ["booking.view", "booking.create", "booking.cancel", "vehicle.view", "vehicle.create", "assistant.use"],
}


def _build_store() -> Dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    pwd_hash = hash_password(os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "Ford@2026!"))
    branches = {
        "branch_main": {"id": "branch_main", "code": "MFS-CHN-01", "name": "Metro Ford – Main Station", "city": "Chennai", "address": "42 Anna Salai", "phone": "+91 44 2250 1000", "is_active": 1, "general_daily_capacity": 20, "repair_daily_capacity": 5, "booking_window_days": 3},
        "branch_north": {"id": "branch_north", "code": "MFS-BLR-02", "name": "Metro Ford – North Hub", "city": "Bengaluru", "address": "18 Bellary Road", "phone": "+91 80 2333 2000", "is_active": 1, "general_daily_capacity": 20, "repair_daily_capacity": 5, "booking_window_days": 3},
    }
    roles = {
        f"role_{c.lower()}": {"id": f"role_{c.lower()}", "code": c, "name": c.replace("_", " ").title(), "description": f"{c} role", "isSystem": True, "isActive": True, "permissions": list(perms)}
        for c, perms in ROLE_PERMS.items()
    }
    users = {
        "usr_admin": {"id": "usr_admin", "email": "admin@metroford.com", "username": "admin", "password_hash": pwd_hash, "fullName": "Vikram Nair", "phone": "+91 98400 10001", "accountType": "STAFF", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_admin", "employeeCode": "EMP-001", "department": "Administration", "designation": "System Administrator"},
        "usr_sm": {"id": "usr_sm", "email": "manager@metroford.com", "username": "manager", "fullName": "Priya Menon", "phone": "+91 98400 10002", "password_hash": pwd_hash, "accountType": "STAFF", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_service_manager", "employeeCode": "EMP-002", "department": "Service Operations", "designation": "Service Manager"},
        "usr_inv": {"id": "usr_inv", "email": "inventory@metroford.com", "username": "inventory", "fullName": "Kiran Rao", "phone": "+91 98400 10003", "password_hash": pwd_hash, "accountType": "STAFF", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_inventory_manager", "employeeCode": "EMP-003", "department": "Parts & Inventory", "designation": "Inventory Manager"},
        "usr_tech1": {"id": "usr_tech1", "email": "amit.tech@metroford.com", "username": "amit.tech", "fullName": "Amit Verma", "phone": "+91 98400 10004", "password_hash": pwd_hash, "accountType": "STAFF", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_technician", "employeeCode": "EMP-004", "department": "Workshop", "designation": "Senior Technician"},
        "usr_desk": {"id": "usr_desk", "email": "desk@metroford.com", "username": "desk", "fullName": "Ananya Das", "phone": "+91 98400 10006", "password_hash": pwd_hash, "accountType": "STAFF", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_service_desk", "employeeCode": "EMP-006", "department": "Front Office", "designation": "Service Desk"},
        "usr_cust1": {"id": "usr_cust1", "email": "aarav.sharma@example.com", "username": "aarav.sharma", "fullName": "Aarav Sharma", "phone": "+91 98765 43210", "password_hash": pwd_hash, "accountType": "CUSTOMER", "status": "ACTIVE", "branchId": "branch_main", "roleId": "role_customer", "employeeCode": None, "department": None, "designation": None},
    }
    return {
        "branches": branches,
        "roles": roles,
        "users": users,
        "sessions": {},
        "invites": {},
        "audit_logs": [{"id": new_id("aud"), "actor_name": "System", "action": "PORTAL_INITIALIZED", "target_type": "system", "target_id": "boot", "branch_id": "branch_main", "branch_name": "Metro Ford – Main Station", "reason": "Startup", "created_at": now}],
        "role_changes": [],
    }


STORE = _build_store()

router = APIRouter()


def _serialize_user(u: Dict[str, Any], session_id: str = "") -> Dict[str, Any]:
    role = STORE["roles"][u["roleId"]]
    branch = STORE["branches"].get(u["branchId"]) if u.get("branchId") else None
    return {
        "id": u["id"],
        "email": u["email"],
        "username": u["username"],
        "fullName": u["fullName"],
        "phone": u["phone"],
        "accountType": u["accountType"],
        "status": u["status"],
        "branchId": u["branchId"],
        "branchName": branch["name"] if branch else None,
        "roles": [{"id": role["id"], "code": role["code"], "name": role["name"]}],
        "permissions": role["permissions"] if role.get("isActive", True) else [],
        "sessionId": session_id,
    }


def _current_user(request: Request) -> Dict[str, Any]:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    sess = STORE["sessions"].get(hash_token(token))
    if not sess or sess.get("revoked"):
        raise HTTPException(status_code=401, detail="Session expired or revoked.")
    u = STORE["users"].get(sess["userId"])
    if not u or u["status"] != "ACTIVE":
        raise HTTPException(status_code=401, detail="Account is inactive.")
    return _serialize_user(u, sess["id"])


def _require_perm(code: str):
    def dep(user: Dict[str, Any] = Depends(_current_user)):
        if code not in user["permissions"]:
            raise HTTPException(status_code=403, detail="Forbidden: insufficient permissions.")
        return user
    return dep


@router.post("/api/auth/login")
def login(response: Response, payload: dict = Body(...)):
    ident = str(payload.get("identifier") or "").strip().lower()
    pwd = str(payload.get("password") or "")
    requested_type = payload.get("account_type") or payload.get("accountType")
    u = next((x for x in STORE["users"].values() if x["email"].lower() == ident or x["username"].lower() == ident), None)
    if not u or not verify_password(pwd, u["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials.")
    if u["status"] != "ACTIVE":
        raise HTTPException(status_code=403, detail="Account is not active.")
    if requested_type in ("CUSTOMER", "STAFF") and u["accountType"] != requested_type:
        expected_tab = "Customer" if u["accountType"] == "CUSTOMER" else "Staff"
        raise HTTPException(status_code=403, detail=f"This is a {expected_tab} account. Please switch to the {expected_tab} tab to sign in.")
    raw_token = generate_opaque_token()
    sess_id = new_id("sess")
    STORE["sessions"][hash_token(raw_token)] = {"id": sess_id, "userId": u["id"], "revoked": False}
    response.set_cookie(SESSION_COOKIE_NAME, raw_token, httponly=True, samesite="lax", path="/", max_age=86400)
    return {"data": {"user": _serialize_user(u, sess_id)}}


@router.post("/api/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if token and hash_token(token) in STORE["sessions"]:
        STORE["sessions"][hash_token(token)]["revoked"] = True
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    return {"data": {"ok": True}}


@router.get("/api/auth/me")
def me(user: Dict[str, Any] = Depends(_current_user)):
    return {"data": {"user": user}}


@router.post("/api/auth/forgot-password")
def forgot_password(payload: dict = Body(...)):
    email = str(payload.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Email is required.")
    u = next((x for x in STORE["users"].values() if x["email"].lower() == email), None)
    data: Dict[str, Any] = {"message": "If an account matches that email, a password reset token has been generated."}
    if u:
        tok = generate_opaque_token()
        exp = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
        STORE["invites"][hash_token(tok)] = {"userId": u["id"], "expiresAt": exp, "used": False}
        if os.getenv("NODE_ENV") != "production":
            data["devResetToken"] = tok
    return {"data": data}


@router.post("/api/auth/reset-password")
def reset_password(payload: dict = Body(...)):
    token = str(payload.get("token") or "").strip()
    pwd = str(payload.get("newPassword") or "")
    inv = STORE["invites"].get(hash_token(token))
    now_iso = datetime.now(timezone.utc).isoformat()
    if not inv or inv.get("used") or (inv.get("expiresAt") and inv["expiresAt"] <= now_iso) or len(pwd) < 8:
        raise HTTPException(status_code=400, detail="Invalid, expired, or already used token (password min 8 chars).")
    u = STORE["users"][inv["userId"]]
    u["password_hash"] = hash_password(pwd)
    u["status"] = "ACTIVE"
    inv["used"] = True
    return {"data": {"message": "Password set. You may now sign in."}}


EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


@router.post("/api/auth/register/customer", status_code=201)
def register_customer(payload: dict = Body(...)):
    full_name = str(payload.get("full_name") or payload.get("fullName") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    pwd = str(payload.get("password") or "")

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")
    if not email or not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(pwd) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")

    if any(u["email"].lower() == email or u["username"].lower() == email for u in STORE["users"].values()):
        raise HTTPException(status_code=409, detail="An account with this email address already exists.")

    uid = new_id("usr")
    # Backend always enforces CUSTOMER role; any frontend-supplied role is ignored
    STORE["users"][uid] = {
        "id": uid,
        "email": email,
        "username": email,
        "password_hash": hash_password(pwd),
        "fullName": full_name,
        "phone": "",
        "accountType": "CUSTOMER",
        "status": "ACTIVE",
        "branchId": "branch_main",
        "roleId": "role_customer",
        "employeeCode": None,
        "department": None,
        "designation": None,
    }
    STORE["audit_logs"].insert(0, {
        "id": new_id("aud"),
        "actor_name": full_name,
        "action": "CUSTOMER_REGISTERED",
        "target_type": "user",
        "target_id": uid,
        "branch_id": "branch_main",
        "branch_name": "Metro Ford – Main Station",
        "reason": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return {
        "data": {
            "userId": uid,
            "email": email,
            "role": "CUSTOMER",
            "message": "Customer account created successfully. Please sign in.",
        }
    }


@router.post("/api/auth/register/staff", status_code=200)
def register_staff(payload: dict = Body(...)):
    full_name = str(payload.get("full_name") or payload.get("fullName") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    token = str(payload.get("invitation_token") or payload.get("invitationToken") or "").strip()
    pwd = str(payload.get("password") or "")

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")
    if not email or not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if not token:
        raise HTTPException(status_code=400, detail="Staff invitation token is required.")
    if len(pwd) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")

    inv = STORE["invites"].get(hash_token(token))
    now_iso = datetime.now(timezone.utc).isoformat()

    if not inv:
        raise HTTPException(status_code=400, detail="Invalid staff invitation token.")
    if inv.get("used"):
        raise HTTPException(status_code=409, detail="This invitation token has already been used.")
    if inv.get("expiresAt") and inv["expiresAt"] <= now_iso:
        raise HTTPException(status_code=400, detail="This invitation token has expired. Ask an Administrator to resend it.")

    u = STORE["users"].get(inv["userId"])
    if not u or u["accountType"] != "STAFF":
        raise HTTPException(status_code=400, detail="Invitation is not linked to a valid staff account.")
    if u["email"].lower() != email:
        raise HTTPException(status_code=403, detail="Email address does not match the invited employee record.")

    # Activate employee with preassigned backend role
    u["fullName"] = full_name
    u["password_hash"] = hash_password(pwd)
    u["status"] = "ACTIVE"
    inv["used"] = True

    assigned_role = STORE["roles"][u["roleId"]]
    STORE["audit_logs"].insert(0, {
        "id": new_id("aud"),
        "actor_name": full_name,
        "action": "STAFF_INVITATION_ACTIVATED",
        "target_type": "user",
        "target_id": u["id"],
        "branch_id": u["branchId"],
        "branch_name": STORE["branches"].get(u["branchId"], {}).get("name", ""),
        "reason": f"Activated with preassigned role {assigned_role['code']}",
        "created_at": now_iso,
    })
    return {
        "data": {
            "userId": u["id"],
            "email": u["email"],
            "role": assigned_role["code"],
            "roleName": assigned_role["name"],
            "message": f"Staff account activated with role {assigned_role['name']}. Please sign in.",
        }
    }


@router.get("/api/admin/dashboard")
def admin_dash(_actor: Dict[str, Any] = Depends(_require_perm("users.view"))):
    staff = [u for u in STORE["users"].values() if u["accountType"] == "STAFF"]
    return {
        "data": {
            "metrics": {
                "totalEmployees": len(staff),
                "activeEmployees": sum(1 for u in staff if u["status"] == "ACTIVE"),
                "inactiveEmployees": sum(1 for u in staff if u["status"] == "INACTIVE"),
                "pendingInvitations": sum(1 for u in staff if u["status"] == "INVITED"),
                "totalRoles": len(STORE["roles"]),
                "totalBranches": len(STORE["branches"]),
            },
            "recentRoleChanges": STORE["role_changes"][-8:],
            "recentActivities": STORE["audit_logs"][-12:],
        }
    }


@router.get("/api/admin/users")
def admin_users(_actor: Dict[str, Any] = Depends(_require_perm("users.view"))):
    out = []
    for u in STORE["users"].values():
        if u["accountType"] != "STAFF":
            continue
        r = STORE["roles"][u["roleId"]]
        b = STORE["branches"].get(u["branchId"])
        out.append({
            "id": u["id"], "email": u["email"], "username": u["username"], "fullName": u["fullName"],
            "phone": u["phone"], "status": u["status"], "branchId": u["branchId"],
            "branchName": b["name"] if b else None, "employeeCode": u["employeeCode"],
            "department": u["department"], "designation": u["designation"],
            "roles": [{"id": r["id"], "code": r["code"], "name": r["name"]}],
        })
    return {"data": out}


@router.post("/api/admin/users", status_code=201)
def admin_create_user(payload: dict = Body(...), actor: Dict[str, Any] = Depends(_require_perm("users.create"))):
    email = str(payload.get("email") or "").strip().lower()
    if any(u["email"].lower() == email for u in STORE["users"].values()):
        raise HTTPException(status_code=409, detail="A user with this email already exists.")
    uid = new_id("usr")
    status = payload.get("status") if payload.get("status") in ("ACTIVE", "INACTIVE") else "INVITED"
    pwd = str(payload.get("initialPassword") or generate_opaque_token())
    STORE["users"][uid] = {
        "id": uid, "email": email, "username": email.split("@")[0], "password_hash": hash_password(pwd),
        "fullName": str(payload.get("fullName")), "phone": str(payload.get("phone") or ""),
        "accountType": "STAFF", "status": status, "branchId": str(payload.get("branchId") or "branch_main"),
        "roleId": str(payload.get("roleId") or "role_inventory_manager"),
        "employeeCode": str(payload.get("employeeCode") or "EMP-NEW"),
        "department": str(payload.get("department") or "Operations"),
        "designation": str(payload.get("designation") or "Staff"),
    }
    inv_tok = generate_opaque_token()
    if status == "INVITED":
        exp = (datetime.now(timezone.utc) + timedelta(hours=72)).isoformat()
        STORE["invites"][hash_token(inv_tok)] = {"userId": uid, "expiresAt": exp, "used": False}
    STORE["audit_logs"].insert(0, {"id": new_id("aud"), "actor_name": actor["fullName"], "action": "EMPLOYEE_CREATED", "target_type": "user", "target_id": uid, "branch_id": payload.get("branchId"), "branch_name": "", "reason": None, "created_at": datetime.now(timezone.utc).isoformat()})
    return {"data": {"id": uid, **({"invitationToken": inv_tok} if status == "INVITED" else {})}}


@router.put("/api/admin/users/{user_id}/roles")
def admin_change_role(user_id: str, payload: dict = Body(...), actor: Dict[str, Any] = Depends(_require_perm("users.assign_role"))):
    if user_id == actor["id"]:
        raise HTTPException(status_code=403, detail="Employees cannot change their own roles.")
    u = STORE["users"].get(user_id)
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")
    new_role_id = str(payload.get("roleId"))
    u["roleId"] = new_role_id
    for s in STORE["sessions"].values():
        if s["userId"] == user_id:
            s["revoked"] = True
    STORE["role_changes"].insert(0, {"id": new_id("pcl"), "change_type": "USER_ROLE_CHANGED", "target_user_name": u["fullName"], "reason": payload.get("reason"), "created_at": datetime.now(timezone.utc).isoformat()})
    return {"data": {"userId": user_id, "sessionsRevoked": True}}


@router.patch("/api/admin/users/{user_id}/status")
def admin_toggle_status(user_id: str, payload: dict = Body(...), _actor: Dict[str, Any] = Depends(_require_perm("users.deactivate"))):
    u = STORE["users"].get(user_id)
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")
    u["status"] = str(payload.get("status") or "ACTIVE")
    return {"data": {"id": user_id, "status": u["status"]}}


@router.get("/api/admin/roles")
def admin_roles(_actor: Dict[str, Any] = Depends(_require_perm("roles.view"))):
    return {"data": [
        {"id": r["id"], "code": r["code"], "name": r["name"], "description": r["description"], "isSystem": r["isSystem"], "isActive": r["isActive"], "permissionCount": len(r["permissions"]), "employeeCount": sum(1 for u in STORE["users"].values() if u["roleId"] == r["id"])}
        for r in STORE["roles"].values()
    ]}


@router.get("/api/admin/permissions")
def admin_perms(_actor: Dict[str, Any] = Depends(_require_perm("roles.view"))):
    return {"data": [{"id": f"p_{i}", "code": c, "module": m, "action": a, "description": c} for i, (c, m, a) in enumerate(SYSTEM_PERMISSIONS)]}


@router.get("/api/admin/roles/{role_id}/permissions")
def admin_role_perms(role_id: str, _actor: Dict[str, Any] = Depends(_require_perm("roles.view"))):
    r = STORE["roles"].get(role_id)
    return {"data": r["permissions"] if r else []}


@router.put("/api/admin/roles/{role_id}/permissions")
def admin_save_perms(role_id: str, payload: dict = Body(...), _actor: Dict[str, Any] = Depends(_require_perm("roles.assign_permissions"))):
    if role_id in STORE["roles"]:
        STORE["roles"][role_id]["permissions"] = list(payload.get("permissionCodes") or [])
    return {"data": {"roleId": role_id}}


@router.get("/api/admin/branches")
def admin_branches(_actor: Dict[str, Any] = Depends(_require_perm("branches.view"))):
    return {"data": [{**b, "employee_count": sum(1 for u in STORE["users"].values() if u["branchId"] == b["id"] and u["accountType"] == "STAFF")} for b in STORE["branches"].values()]}


@router.get("/api/admin/audit-logs")
def admin_audit(_actor: Dict[str, Any] = Depends(_require_perm("audit_logs.view"))):
    return {"data": STORE["audit_logs"]}


@router.get("/api/dealer/workspace")
def dealer_workspace(user: Dict[str, Any] = Depends(_current_user)):
    return {
        "data": {
            "branchId": user.get("branchId") or "branch_main",
            "capacity": [],
            "vehicleModels": [],
            "customers": [],
            "vehicles": [],
            "warranties": [],
            "bookings": [],
            "serviceRecords": [],
            "inspections": [],
            "repairTasks": [],
            "technicians": [],
            "parts": [],
            "stockMovements": [],
            "notifications": [],
        }
    }
