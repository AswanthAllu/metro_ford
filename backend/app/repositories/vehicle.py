from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Vehicle


class VehicleRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        return self._session.get(Vehicle, vehicle_id)

    def get_by_registration(self, registration_number: str) -> Vehicle | None:
        stmt = select(Vehicle).where(Vehicle.registration_number == registration_number)
        return self._session.scalar(stmt)

    def list_by_customer(self, customer_id: UUID) -> list[Vehicle]:
        stmt = select(Vehicle).where(Vehicle.customer_id == customer_id)
        return list(self._session.scalars(stmt).all())

    def create(
        self,
        *,
        customer_id: UUID,
        vehicle_model_id: UUID,
        registration_number: str,
        manufacturing_year: int | None,
        vin: str | None,
    ) -> Vehicle:
        vehicle = Vehicle(
            customer_id=customer_id,
            vehicle_model_id=vehicle_model_id,
            registration_number=registration_number,
            manufacturing_year=manufacturing_year,
            vin=vin,
        )
        self._session.add(vehicle)
        self._session.commit()
        self._session.refresh(vehicle)
        return vehicle

    def update(
        self,
        vehicle: Vehicle,
        *,
        registration_number: str | None = None,
        manufacturing_year: int | None = None,
        vin: str | None = None,
    ) -> Vehicle:
        if registration_number is not None:
            vehicle.registration_number = registration_number
        if manufacturing_year is not None:
            vehicle.manufacturing_year = manufacturing_year
        if vin is not None:
            vehicle.vin = vin
        self._session.commit()
        self._session.refresh(vehicle)
        return vehicle
