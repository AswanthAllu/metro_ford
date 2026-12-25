"""Deterministic, idempotent development seed script for Metro Ford Service."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
import os
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import (
    Booking,
    BookingAllocation,
    Customer,
    InventoryStock,
    Part,
    ServiceOrder,
    ServiceType,
    StaffChatMessage,
    StockMovement,
    User,
    Vehicle,
    VehicleModel,
)
from app.db.session import get_engine

SEED_NS = UUID("8b7d4c10-2c34-4a51-9b88-112233445566")


def _det_id(key: str) -> UUID:
    return uuid5(SEED_NS, key)


FORD_MODELS = [
    ("f150", "Ford F-150", "2021–2026", "Pickup Truck", "3.5L EcoBoost V6 / 5.0L V8", "Gasoline"),
    ("explorer", "Ford Explorer", "2020–2026", "3-Row SUV", "2.3L EcoBoost I4 / 3.0L V6", "Gasoline"),
    ("mustang", "Ford Mustang", "2022–2026", "Coupe / Convertible", "2.3L EcoBoost / 5.0L Coyote V8", "Gasoline"),
    ("escape", "Ford Escape", "2020–2026", "Compact SUV", "1.5L EcoBoost / 2.5L Hybrid", "Hybrid"),
    ("bronco", "Ford Bronco", "2021–2026", "Off-Road SUV", "2.3L EcoBoost / 2.7L V6", "Gasoline"),
]

TECHNICIANS = [
    # 5 General Service Technicians
    ("Amit Verma", "amit.gs@metroford.com", "amit.gs", "GENERAL", ["general_service", "ac_cooling"], "Bay 01"),
    ("Suresh Iyer", "suresh.gs@metroford.com", "suresh.gs", "GENERAL", ["general_service"], "Bay 02"),
    ("Deepak Nair", "deepak.gs@metroford.com", "deepak.gs", "GENERAL", ["general_service", "electrical"], "Bay 03"),
    ("Rohan Kulkarni", "rohan.gs@metroford.com", "rohan.gs", "GENERAL", ["general_service"], "Bay 04"),
    ("Karthik Raj", "karthik.gs@metroford.com", "karthik.gs", "GENERAL", ["general_service"], "Bay 05"),
    # 5 Repair Technicians
    ("Vikram Chauhan", "vikram.rep@metroford.com", "vikram.rep", "REPAIR", ["engine_mechanical", "brakes"], "Bay 06"),
    ("Manoj Tiwari", "manoj.rep@metroford.com", "manoj.rep", "REPAIR", ["brakes", "suspension_steering"], "Bay 07"),
    ("Arjun Reddy", "arjun.rep@metroford.com", "arjun.rep", "REPAIR", ["electrical", "ac_cooling"], "Bay 08"),
    ("Sanjay Patel", "sanjay.rep@metroford.com", "sanjay.rep", "REPAIR", ["ac_cooling", "engine_mechanical"], "Bay 09"),
    ("Prashant Menon", "prashant.rep@metroford.com", "prashant.rep", "REPAIR", ["suspension_steering", "engine_mechanical"], "Bay 10"),
]

PARTS_CATALOGUE = [
    ("MFS-OIL-101", "Motorcraft Oil Filter FL-500S", "engine_mechanical", ["f150", "explorer", "mustang", "escape", "bronco"], 650.0, 28, 6),
    ("MFS-ENG-202", "EcoBoost Timing Belt & Tensioner Kit", "engine_mechanical", ["f150", "explorer", "escape", "bronco"], 12400.0, 8, 3),
    ("MFS-BRK-301", "Front Ceramic Brake Pad Set", "brakes", ["f150", "explorer", "mustang", "escape", "bronco"], 4200.0, 16, 5),
    ("MFS-BRK-302", "Vented Brake Rotor Pair", "brakes", ["f150", "mustang", "bronco"], 7800.0, 6, 3),
    ("MFS-ELC-401", "Motorcraft AGM 12V Battery", "electrical", ["f150", "explorer", "mustang", "escape", "bronco"], 9500.0, 10, 4),
    ("MFS-ELC-402", "Alternator Assembly 150A", "electrical", ["f150", "explorer", "mustang"], 16200.0, 4, 2),
    ("MFS-AC-501", "AC Compressor & Clutch Assembly", "ac_cooling", ["f150", "explorer", "escape", "bronco"], 18500.0, 5, 2),
    ("MFS-AC-502", "Cabin Air Filter & Refrigerant Pack", "ac_cooling", ["f150", "explorer", "mustang", "escape", "bronco"], 1800.0, 22, 6),
    ("MFS-SUS-601", "Front Strut & Coil Spring Assembly", "suspension_steering", ["f150", "explorer", "bronco"], 11200.0, 7, 3),
    ("MFS-SUS-602", "Lower Control Arm & Ball Joint", "suspension_steering", ["mustang", "escape", "explorer"], 8400.0, 9, 4),
]

CUSTOMER_NAMES = [
    "Aarav Sharma", "Diya Nair", "Kabir Mehta", "Ananya Iyer", "Rohan Deshmukh",
    "Sneha Kulkarni", "Aditya Verma", "Meera Krishnan", "Siddharth Joshi", "Pooja Menon",
    "Rahul Bhatia", "Neha Kapoor", "Varun Malhotra", "Ishita Chatterjee", "Nikhil Rao",
    "Kavya Subramanian", "Gaurav Khanna", "Tanvi Agarwal", "Kunal Bansal", "Riya Sen",
    "Devansh Patel", "Shruti Hegde", "Yashwant Sinha", "Nandini Bose", "Pranav Shetty",
    "Aishwarya Pillai", "Harshvardhan Goel", "Mitali Shah", "Abhishek Saxena", "Swati Mishra",
]


def seed_database(session: Session) -> dict[str, int]:
    """Seed 5 Ford models, 10 technicians, 30 customers & vehicles, parts, and sample bookings."""
    demo_pwd = os.getenv("DEMO_SEED_PASSWORD", "Ford@2026!")
    pwd_hash = hash_password(demo_pwd)

    # 1. Vehicle Models (5 Ford models)
    model_map: dict[str, VehicleModel] = {}
    for code, name, yr, body, eng, fuel in FORD_MODELS:
        m = session.scalar(select(VehicleModel).where(VehicleModel.code == code))
        if m is None:
            m = VehicleModel(
                id=_det_id(f"model:{code}"),
                code=code,
                model_name=name,
                variant=body,
                fuel_type=fuel,
                year_range=yr,
                body_style=body,
                engine_options=eng,
            )
            session.add(m)
        model_map[code] = m
    session.flush()

    # 2. Service Types
    gs_type = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
    if gs_type is None:
        gs_type = ServiceType(
            id=_det_id("stype:general"),
            name="General Service",
            category="SERVICE",
            estimated_duration=180,
            base_price=Decimal("4500.00"),
        )
        session.add(gs_type)

    rep_type = session.scalar(select(ServiceType).where(ServiceType.category == "REPAIR"))
    if rep_type is None:
        rep_type = ServiceType(
            id=_det_id("stype:repair"),
            name="Repair Service",
            category="REPAIR",
            estimated_duration=480,
            base_price=Decimal("9500.00"),
        )
        session.add(rep_type)
    session.flush()

    # 3. Core Staff + 10 Technicians
    core_staff = [
        ("Vikram Nair", "admin@metroford.com", "admin", "ADMIN", None, None, None),
        ("Alan Cooper", "desk@metroford.com", "desk", "SERVICE_DESK", None, None, None),
        ("Priya Menon", "manager@metroford.com", "manager", "SERVICE_MANAGER", None, None, None),
        ("Kiran Rao", "inventory@metroford.com", "inventory", "INVENTORY_MANAGER", None, None, None),
    ]
    for name, email, uname, role, rg, skills, bay in core_staff:
        u = session.scalar(select(User).where(User.email == email))
        if u is None:
            session.add(
                User(
                    id=_det_id(f"user:{email}"),
                    name=name,
                    email=email,
                    username=uname,
                    password_hash=pwd_hash,
                    role=role,
                    role_group=rg,
                    skills=skills,
                    bay_number=bay,
                    is_active=True,
                )
            )

    tech_users: list[User] = []
    for name, email, uname, rg, skills, bay in TECHNICIANS:
        u = session.scalar(select(User).where(User.email == email))
        if u is None:
            u = User(
                id=_det_id(f"user:{email}"),
                name=name,
                email=email,
                username=uname,
                password_hash=pwd_hash,
                role="TECHNICIAN",
                role_group=rg,
                skills=skills,
                bay_number=bay,
                is_active=True,
            )
            session.add(u)
        tech_users.append(u)
    session.flush()

    # 4. 30 Customers + 30 Ford Vehicles
    model_codes = [m[0] for m in FORD_MODELS]
    colors = ["Oxford White", "Agate Black", "Iconic Silver", "Velocity Blue", "Rapid Red"]
    customers: list[Customer] = []
    vehicles: list[Vehicle] = []

    for idx, cname in enumerate(CUSTOMER_NAMES):
        email = f"{cname.lower().replace(' ', '.')}@example.com"
        c = session.scalar(select(Customer).where(Customer.email == email))
        if c is None:
            c = Customer(
                id=_det_id(f"cust:{idx+1}"),
                name=cname,
                email=email,
                phone=f"+91 98400 {10100 + idx}",
                address=f"{10 + idx} Anna Salai, Chennai",
                password_hash=pwd_hash,
            )
            session.add(c)
        customers.append(c)

        reg = f"TN09MF{1001 + idx}"
        v = session.scalar(select(Vehicle).where(Vehicle.registration_number == reg))
        if v is None:
            mcode = model_codes[idx % len(model_codes)]
            v = Vehicle(
                id=_det_id(f"veh:{reg}"),
                customer_id=c.id,
                vehicle_model_id=model_map[mcode].id,
                registration_number=reg,
                manufacturing_year=2021 + (idx % 5),
                vin=f"1FTFW1E50NFA{10000 + idx}",
                color=colors[idx % len(colors)],
                odometer_km=12000 + (idx * 2400),
            )
            session.add(v)
        vehicles.append(v)
    session.flush()

    # 5. Parts Catalogue & InventoryStock
    for pnum, pname, cat, compat, price, qty, reorder in PARTS_CATALOGUE:
        p = session.scalar(select(Part).where(Part.part_number == pnum))
        if p is None:
            p = Part(
                id=_det_id(f"part:{pnum}"),
                part_number=pnum,
                name=pname,
                category=cat,
                compatible_models=compat,
                unit_price=Decimal(str(price)),
                reorder_level=reorder,
            )
            session.add(p)
            session.flush()
            session.add(
                InventoryStock(
                    id=_det_id(f"stock:{pnum}"),
                    part_id=p.id,
                    on_hand_qty=qty,
                    reserved_qty=0,
                )
            )
            session.add(
                StockMovement(
                    id=_det_id(f"mov:init:{pnum}"),
                    part_id=p.id,
                    transaction_type="RECEIPT",
                    quantity=qty,
                    action_type="RECEIPT",
                    reason="Initial dealership warehouse seed",
                    created_at=datetime.now(UTC).replace(tzinfo=None),
                )
            )
    session.flush()

    # 6. Sample Bookings & Completed Service History
    today = date.today()
    sample_bookings = [
        ("BK-1001", customers[0], vehicles[0], gs_type, today, 1, "COMPLETED", "30,000 km general service & oil change"),
        ("BK-1002", customers[1], vehicles[1], rep_type, today, 2, "CONFIRMED", "Front brake squeal & rotor inspection"),
        ("BK-1003", customers[2], vehicles[2], gs_type, today + timedelta(days=1), 1, "CONFIRMED", "Annual filter & AC checkup"),
    ]
    for bnum, cust, veh, stype, bdate, ddays, bstat, concern in sample_bookings:
        b = session.scalar(select(Booking).where(Booking.booking_number == bnum))
        if b is None:
            b = Booking(
                id=_det_id(f"booking:{bnum}"),
                booking_number=bnum,
                customer_id=cust.id,
                vehicle_id=veh.id,
                service_type_id=stype.id,
                booking_date=datetime.combine(bdate, datetime.min.time()).replace(hour=10),
                customer_concern=concern,
                status=bstat,
                duration_days=ddays,
                source="STAFF",
            )
            session.add(b)
            session.flush()
            cat = "GENERAL" if stype.category == "SERVICE" else "REPAIR"
            for offset in range(ddays):
                session.add(
                    BookingAllocation(
                        id=_det_id(f"alloc:{bnum}:{offset}"),
                        booking_id=b.id,
                        allocation_date=bdate + timedelta(days=offset),
                        service_category=cat,
                    )
                )
            if bstat == "COMPLETED":
                session.add(
                    ServiceOrder(
                        id=_det_id(f"so:{bnum}"),
                        booking_id=b.id,
                        odometer=veh.odometer_km or 30000,
                        concern=concern,
                        service_type="GENERAL",
                        status="COMPLETED",
                        repair_plan_status="NOT_REQUIRED",
                        work_summary="Oil, filter, and AC checkup completed.",
                        check_in_at=datetime.now(UTC).replace(tzinfo=None) - timedelta(hours=4),
                        completed_at=datetime.now(UTC).replace(tzinfo=None) - timedelta(hours=1),
                    )
                )

    # 7. Sample Staff Chat Message
    sm_user = session.scalar(select(User).where(User.email == "manager@metroford.com"))
    if sm_user is not None and session.scalar(select(StaffChatMessage)) is None:
        session.add(
            StaffChatMessage(
                id=_det_id("staff_chat:welcome"),
                channel="WORKSHOP_GENERAL",
                sender_user_id=sm_user.id,
                message_text="Morning team — 20 General Service bays and 5 Repair bays are active today. Please coordinate parts requests here.",
                created_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )

    session.commit()
    return {
        "models": len(FORD_MODELS),
        "technicians": len(tech_users),
        "customers": len(customers),
        "vehicles": len(vehicles),
        "parts": len(PARTS_CATALOGUE),
    }


def main() -> None:
    with Session(get_engine()) as session:
        summary = seed_database(session)
        print("Seeded Metro Ford Service:", summary)


if __name__ == "__main__":
    main()
