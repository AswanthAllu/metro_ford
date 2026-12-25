from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError

from app.db.models import Vehicle
from app.repositories.vehicle import VehicleRepository


class VehicleService:
    def __init__(self, repo: VehicleRepository) -> None:
        self._repo = repo

    def list_for_customer(self, customer_id: UUID) -> list[Vehicle]:
        return self._repo.list_by_customer(customer_id)

    def add_vehicle(
        self,
        *,
        customer_id: UUID,
        vehicle_model_id: UUID,
        registration_number: str,
        manufacturing_year: int | None,
        vin: str | None,
    ) -> Vehicle:
        normalized_reg = registration_number.strip().upper()
        if self._repo.get_by_registration(normalized_reg) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Vehicle registration number already exists.",
            )
        try:
            return self._repo.create(
                customer_id=customer_id,
                vehicle_model_id=vehicle_model_id,
                registration_number=normalized_reg,
                manufacturing_year=manufacturing_year,
                vin=vin.strip().upper() if vin else None,
            )
        except IntegrityError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Vehicle registration number or VIN already exists.",
            ) from exc

    def update_vehicle(
        self,
        *,
        customer_id: UUID,
        vehicle_id: UUID,
        registration_number: str | None = None,
        manufacturing_year: int | None = None,
        vin: str | None = None,
    ) -> Vehicle:
        vehicle = self._repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found.",
            )
        if vehicle.customer_id != customer_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this vehicle.",
            )
        return self._repo.update(
            vehicle,
            registration_number=registration_number.strip().upper() if registration_number else None,
            manufacturing_year=manufacturing_year,
            vin=vin.strip().upper() if vin else None,
        )
