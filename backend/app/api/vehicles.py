from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.customers import get_current_customer
from app.db.models import Customer, VehicleModel
from app.db.session import get_session
from app.repositories.vehicle import VehicleRepository
from app.services.vehicle import VehicleService

router = APIRouter(prefix="/api/vehicles", tags=["vehicles"])


class VehicleCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    vehicle_model_id: UUID
    registration_number: str = Field(min_length=1, max_length=30)
    manufacturing_year: int | None = Field(default=None, ge=1900, le=2100)
    vin: str | None = Field(default=None, max_length=50)


class VehicleResponse(BaseModel):
    id: UUID
    customer_id: UUID
    vehicle_model_id: UUID
    registration_number: str
    manufacturing_year: int | None
    vin: str | None


class VehicleModelResponse(BaseModel):
    id: UUID
    model_name: str
    variant: str | None
    fuel_type: str


def get_vehicle_service(session: Session = Depends(get_session)) -> VehicleService:
    return VehicleService(VehicleRepository(session))


@router.get("/models", response_model=list[VehicleModelResponse])
def list_vehicle_models(
    session: Session = Depends(get_session),
) -> list[VehicleModelResponse]:
    models = session.scalars(select(VehicleModel).order_by(VehicleModel.model_name.asc())).all()
    return [
        VehicleModelResponse(
            id=m.id,
            model_name=m.model_name,
            variant=m.variant,
            fuel_type=m.fuel_type,
        )
        for m in models
    ]


@router.get("", response_model=list[VehicleResponse])
def list_my_vehicles(
    current_customer: Customer = Depends(get_current_customer),
    service: VehicleService = Depends(get_vehicle_service),
) -> list[VehicleResponse]:
    vehicles = service.list_for_customer(current_customer.id)
    return [
        VehicleResponse(
            id=v.id,
            customer_id=v.customer_id,
            vehicle_model_id=v.vehicle_model_id,
            registration_number=v.registration_number,
            manufacturing_year=v.manufacturing_year,
            vin=v.vin,
        )
        for v in vehicles
    ]


@router.post("", response_model=VehicleResponse, status_code=status.HTTP_201_CREATED)
def add_vehicle(
    payload: VehicleCreateRequest,
    current_customer: Customer = Depends(get_current_customer),
    service: VehicleService = Depends(get_vehicle_service),
) -> VehicleResponse:
    vehicle = service.add_vehicle(
        customer_id=current_customer.id,
        vehicle_model_id=payload.vehicle_model_id,
        registration_number=payload.registration_number,
        manufacturing_year=payload.manufacturing_year,
        vin=payload.vin,
    )
    return VehicleResponse(
        id=vehicle.id,
        customer_id=vehicle.customer_id,
        vehicle_model_id=vehicle.vehicle_model_id,
        registration_number=vehicle.registration_number,
        manufacturing_year=vehicle.manufacturing_year,
        vin=vehicle.vin,
    )
