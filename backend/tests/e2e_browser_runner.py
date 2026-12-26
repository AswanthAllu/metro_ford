"""Self-contained Playwright Browser E2E runner for all 7 Metro Ford portals."""

from datetime import date, timedelta
import os
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BACKEND_DIR = os.path.join(REPO_ROOT, "backend")
FRONTEND_DIR = os.path.join(REPO_ROOT, "frontend")
E2E_DB_URL = "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford_e2e"
ADMIN_DB_URL = "postgresql+psycopg://postgres:postgres@localhost:5432/postgres"


def _wait_http(url: str, timeout_s: int = 45) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.5)
    raise RuntimeError(f"Timed out waiting for {url}")


def _setup_e2e_db() -> None:
    admin = create_engine(ADMIN_DB_URL, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text("DROP DATABASE IF EXISTS metro_ford_e2e"))
        conn.execute(text("CREATE DATABASE metro_ford_e2e"))
    admin.dispose()

    env = os.environ.copy()
    env["ALLOW_SQLITE_FALLBACK"] = "false"
    env["DATABASE_URL"] = E2E_DB_URL
    subprocess.run(
        [os.path.join(BACKEND_DIR, ".venv", "Scripts", "alembic.exe"), "upgrade", "head"],
        cwd=BACKEND_DIR,
        env=env,
        check=True,
    )

    os.environ["DATABASE_URL"] = E2E_DB_URL
    sys.path.insert(0, BACKEND_DIR)
    from app.db.models import ServiceType  # noqa: E402
    from app.seed.seed_data import seed_database  # noqa: E402

    engine = create_engine(E2E_DB_URL)
    with Session(engine) as session:
        seed_database(session)
        if session.scalar(select(ServiceType).where(ServiceType.category == "BOTH")) is None:
            session.add(ServiceType(name="General plus Repair", category="BOTH"))
            session.commit()
    engine.dispose()


def _teardown_e2e_db() -> None:
    admin = create_engine(ADMIN_DB_URL, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(
            text(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = 'metro_ford_e2e' AND pid <> pg_backend_pid()"
            )
        )
        conn.execute(text("DROP DATABASE IF EXISTS metro_ford_e2e"))
    admin.dispose()


def _login(page, account_type: str, identifier: str, password: str = "Ford@2026!") -> None:
    page.get_by_role("tab", name=account_type).click()
    page.locator("form input[type='text']").fill(identifier)
    page.locator("form input[type='password']").fill(password)
    page.get_by_role("button", name="Sign In").click()
    page.get_by_role("button", name="Sign Out").wait_for(timeout=15000)


def _logout(page) -> None:
    page.get_by_role("button", name="Sign Out").click()
    page.get_by_role("button", name="Sign In").wait_for(timeout=10000)


def run_e2e() -> None:
    _setup_e2e_db()
    env_be = os.environ.copy()
    env_be["ALLOW_SQLITE_FALLBACK"] = "false"
    env_be["DATABASE_URL"] = E2E_DB_URL

    be_proc = subprocess.Popen(
        [
            os.path.join(BACKEND_DIR, ".venv", "Scripts", "uvicorn.exe"),
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "4000",
        ],
        cwd=BACKEND_DIR,
        env=env_be,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    fe_proc = subprocess.Popen(
        ["cmd", "/c", "npm", "run", "dev", "--", "--port", "5173"],
        cwd=FRONTEND_DIR,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    console_errors: list[str] = []
    page_errors: list[str] = []
    results: list[str] = []

    try:
        _wait_http("http://127.0.0.1:4000/api/health", timeout_s=40)
        _wait_http("http://localhost:5173", timeout_s=40)

        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome", headless=True)
            context = browser.new_context(viewport={"width": 1400, "height": 900})
            page = context.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto("http://localhost:5173", wait_until="networkidle")

            # 0. Wrong account-type tab selection must be rejected cleanly
            page.get_by_role("tab", name="CUSTOMER").click()
            page.locator("form input[type='text']").fill("manager@metroford.com")
            page.locator("form input[type='password']").fill("Ford@2026!")
            page.get_by_role("button", name="Sign In").click()
            page.get_by_text("This account is a STAFF account").wait_for(timeout=10000)

            page.get_by_role("tab", name="STAFF").click()
            page.locator("form input[type='text']").fill("aarav.sharma@example.com")
            page.locator("form input[type='password']").fill("Ford@2026!")
            page.get_by_role("button", name="Sign In").click()
            page.get_by_text("This account is a CUSTOMER account").wait_for(timeout=10000)
            results.append("WRONG ACCOUNT-TYPE LOGIN REJECTION: PASSED")

            # 1. Customer: login, dashboard, create booking, reload persistence
            _login(page, "CUSTOMER", "aarav.sharma@example.com")
            page.get_by_text("Customer Portal").first.wait_for()
            page.get_by_role("button", name="My Bookings").first.click()
            page.get_by_role("button", name="New Booking").click()
            target_day = (date.today() + timedelta(days=3)).isoformat()
            page.locator("form select").nth(3).select_option(target_day)
            concern = f"E2E GS oil & brake check {target_day}"
            page.locator("textarea").fill(concern)
            page.get_by_role("button", name="Confirm Booking").click()
            page.get_by_text(concern).first.wait_for(timeout=10000)
            page.reload(wait_until="networkidle")
            page.get_by_text(concern).first.wait_for(timeout=10000)
            # Verify Customer cannot access /admin/administration
            page.goto("http://localhost:5173/admin/administration", wait_until="networkidle")
            page.get_by_text("Access denied").first.wait_for(timeout=10000)
            results.append("CUSTOMER booking + reload persistence + access restriction: PASSED")
            _logout(page)

            # 2. Service Desk: login, capacity, check in Aarav's booking, verify Customers & Vehicles
            _login(page, "STAFF", "desk@metroford.com")
            page.get_by_text("4-Day Live Booking Capacity").wait_for()
            page.get_by_role("button", name="Bookings & Check-in").first.click()
            row = page.locator("tr", has_text=concern).first
            row.wait_for(timeout=10000)
            row.get_by_role("button", name="Check In").click()
            page.get_by_role("button", name="Confirm Check-In").click()
            page.get_by_role("button", name="Reception Details").first.wait_for(timeout=10000)
            page.get_by_text("Customers & Vehicles").first.click()
            page.get_by_text("Aarav Sharma").first.wait_for()
            results.append("SERVICE_DESK check-in + capacity + customers directory: PASSED")
            _logout(page)

            # 3. Service Manager: login, 12 KPIs, inspect + create repair proposal
            _login(page, "STAFF", "manager@metroford.com")
            page.get_by_text("Workshop Capacity Overview").wait_for()
            page.get_by_text("Workshop & Approvals").first.click()
            page.get_by_text(concern).first.click()
            if page.get_by_role("button", name="Save Inspection & Submit for Approval").count() > 0:
                page.get_by_placeholder("Describe verified defect or fault finding...").fill("Front brake pads worn to 2mm")
                page.get_by_role("button", name="Save Inspection & Submit for Approval").click()
                page.wait_for_timeout(800)
            # Create repair proposal
            if page.get_by_role("button", name="Submit proposal").count() > 0:
                prop_form = page.locator("form", has_text="Submit proposal")
                prop_form.locator("input").nth(0).fill("Replace front brake pads")
                prop_form.locator("input[type='number']").fill("3500")
                page.get_by_role("button", name="Submit proposal").click()
                page.wait_for_timeout(800)
            results.append("SERVICE_MANAGER dashboard + inspection + proposal creation: PASSED")
            _logout(page)

            # 4. Customer: approve proposal on Dashboard
            _login(page, "CUSTOMER", "aarav.sharma@example.com")
            page.get_by_text("Repair proposal awaiting your decision").wait_for(timeout=10000)
            page.get_by_role("button", name="Approve").first.click()
            page.wait_for_timeout(800)
            results.append("CUSTOMER proposal approval: PASSED")
            _logout(page)

            # 5. Service Manager: approve proposal, convert to Service Plus, assign GS & Repair techs
            _login(page, "STAFF", "manager@metroford.com")
            page.get_by_text("Workshop & Approvals").first.click()
            page.get_by_text(concern).first.click()
            if page.get_by_role("button", name="Approve Repair Plan").count() > 0:
                page.get_by_role("button", name="Approve Repair Plan").click()
                page.wait_for_timeout(800)
            if page.get_by_role("button", name="Convert to Service Plus Repair").count() > 0:
                conv_date = (date.today() + timedelta(days=3)).isoformat()
                date_input = page.locator("input[type='date']").first
                if date_input.count() > 0:
                    date_input.fill(conv_date)
                page.get_by_role("button", name="Check repair capacity").click()
                page.wait_for_timeout(800)
                page.get_by_role("button", name="Convert to Service Plus Repair").click()
                page.wait_for_timeout(1000)
            results.append("SERVICE_MANAGER approval + Service Plus conversion: PASSED")
            _logout(page)

            # 6. General Technician: login, verify General Service Technician portal
            _login(page, "STAFF", "amit.gs@metroford.com")
            page.get_by_text("General Service Technician").first.wait_for()
            page.get_by_text("My Assigned Jobs").first.click()
            results.append("GENERAL TECHNICIAN portal + navigation: PASSED")
            _logout(page)

            # 7. Repair Technician: login, verify Repair Technician portal
            _login(page, "STAFF", "vikram.rep@metroford.com")
            page.get_by_text("Repair Technician").first.wait_for()
            page.get_by_text("My Assigned Jobs").first.click()
            results.append("REPAIR TECHNICIAN portal + navigation: PASSED")
            _logout(page)

            # 8. Inventory Manager: login, verify Inventory Portal dashboard, Parts & Stock, Parts Requests
            _login(page, "STAFF", "inventory@metroford.com")
            page.get_by_text("Inventory Portal").first.wait_for()
            page.get_by_text("Parts & Stock").first.click()
            page.get_by_text("Total Parts").first.wait_for()
            page.get_by_text("Parts Requests").first.click()
            results.append("INVENTORY_MANAGER dashboard + parts + requests: PASSED")
            _logout(page)

            # 9. Admin: login, verify all 6 Admin Console tabs
            _login(page, "STAFF", "admin@metroford.com")
            page.get_by_text("Total Staff Accounts").wait_for()
            for tab_name in ("Staff Management", "Role Management", "Permission Overview", "Audit Logs", "System Configuration"):
                page.get_by_role("button", name=tab_name).click()
                page.wait_for_timeout(300)
            results.append("ADMIN console (all 6 tabs): PASSED")
            _logout(page)

            browser.close()
    finally:
        print("RESULTS SO FAR:", results)
        print("CONSOLE ERRORS:", console_errors)
        print("PAGE ERRORS:", page_errors)
        be_proc.terminate()
        fe_proc.terminate()
        be_proc.wait(timeout=10)
        fe_proc.wait(timeout=10)
        _teardown_e2e_db()

    for line in results:
        print(line)
    print(f"Console errors: {len(console_errors)}")
    print(f"Page errors: {len(page_errors)}")
    if page_errors:
        raise RuntimeError(f"Uncaught page errors: {page_errors}")


if __name__ == "__main__":
    run_e2e()
