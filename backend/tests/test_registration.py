from fastapi.testclient import TestClient

from app.main import app


def test_customer_registration_assigns_customer_and_rejects_duplicates():
    client = TestClient(app)

    # Attempt to pass role=ADMIN must be ignored; backend enforces CUSTOMER
    res = client.post(
        "/api/auth/register/customer",
        json={
            "full_name": "Neha Kapoor",
            "email": "neha.kapoor@example.com",
            "password": "StrongPassword123",
            "role": "ADMIN",
        },
    )
    assert res.status_code == 201
    assert res.json()["data"]["role"] == "CUSTOMER"

    # Duplicate email rejected
    dup = client.post(
        "/api/auth/register/customer",
        json={
            "full_name": "Neha Kapoor",
            "email": "neha.kapoor@example.com",
            "password": "StrongPassword123",
        },
    )
    assert dup.status_code == 409

    # Login works and has CUSTOMER role only
    login_res = client.post(
        "/api/auth/login",
        json={"identifier": "neha.kapoor@example.com", "password": "StrongPassword123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["data"]["user"]["roles"][0]["code"] == "CUSTOMER"


def test_staff_registration_requires_valid_single_use_invitation():
    admin_client = TestClient(app)
    assert (
        admin_client.post(
            "/api/auth/login",
            json={"identifier": "admin@metroford.com", "password": "Ford@2026!"},
        ).status_code
        == 200
    )

    # Admin creates invited staff user with SERVICE_MANAGER role
    inv_res = admin_client.post(
        "/api/admin/users",
        json={
            "fullName": "Deepak Verma",
            "employeeCode": "EMP-777",
            "email": "deepak.verma@metroford.com",
            "phone": "+91 98400 77777",
            "branchId": "branch_main",
            "roleId": "role_service_manager",
            "status": "INVITED",
        },
    )
    assert inv_res.status_code == 201
    token = inv_res.json()["data"]["invitationToken"]

    staff_client = TestClient(app)

    # Invalid token rejected
    assert (
        staff_client.post(
            "/api/auth/register/staff",
            json={
                "full_name": "Deepak Verma",
                "email": "deepak.verma@metroford.com",
                "invitation_token": "bogus-token",
                "password": "StaffPassword123",
            },
        ).status_code
        == 400
    )

    # Valid token activates staff with preassigned SERVICE_MANAGER role
    reg_res = staff_client.post(
        "/api/auth/register/staff",
        json={
            "full_name": "Deepak Verma",
            "email": "deepak.verma@metroford.com",
            "invitation_token": token,
            "password": "StaffPassword123",
        },
    )
    assert reg_res.status_code == 200
    assert reg_res.json()["data"]["role"] == "SERVICE_MANAGER"

    # Reusing the same invitation token is rejected (409)
    reuse = staff_client.post(
        "/api/auth/register/staff",
        json={
            "full_name": "Deepak Verma",
            "email": "deepak.verma@metroford.com",
            "invitation_token": token,
            "password": "StaffPassword123",
        },
    )
    assert reuse.status_code == 409

    # Staff can now sign in with SERVICE_MANAGER role
    login_res = staff_client.post(
        "/api/auth/login",
        json={"identifier": "deepak.verma@metroford.com", "password": "StaffPassword123", "account_type": "STAFF"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["data"]["user"]["roles"][0]["code"] == "SERVICE_MANAGER"

    # Staff trying to sign in on Customer tab is rejected (403)
    wrong_tab = staff_client.post(
        "/api/auth/login",
        json={"identifier": "deepak.verma@metroford.com", "password": "StaffPassword123", "account_type": "CUSTOMER"},
    )
    assert wrong_tab.status_code == 403
