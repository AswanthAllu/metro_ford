"""Wave 4 Admin Portal, Staff RBAC, Branch, and Audit Log API."""

from fastapi import APIRouter

from app.routers.portal import (
    admin_audit,
    admin_branches,
    admin_change_role,
    admin_create_user,
    admin_dash,
    admin_perms,
    admin_role_perms,
    admin_roles,
    admin_save_perms,
    admin_toggle_status,
    admin_users,
)

router = APIRouter(tags=["admin"])

router.add_api_route("/api/admin/dashboard", admin_dash, methods=["GET"])
router.add_api_route("/api/admin/users", admin_users, methods=["GET"])
router.add_api_route("/api/admin/users", admin_create_user, methods=["POST"], status_code=201)
router.add_api_route("/api/admin/users/{user_id}/roles", admin_change_role, methods=["PUT"])
router.add_api_route("/api/admin/users/{user_id}/status", admin_toggle_status, methods=["PATCH"])
router.add_api_route("/api/admin/roles", admin_roles, methods=["GET"])
router.add_api_route("/api/admin/permissions", admin_perms, methods=["GET"])
router.add_api_route("/api/admin/roles/{role_id}/permissions", admin_role_perms, methods=["GET"])
router.add_api_route("/api/admin/roles/{role_id}/permissions", admin_save_perms, methods=["PUT"])
router.add_api_route("/api/admin/branches", admin_branches, methods=["GET"])
router.add_api_route("/api/admin/audit-logs", admin_audit, methods=["GET"])
