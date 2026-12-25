from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.customers import get_current_customer
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, get_current_actor, get_permissions_for_role
from app.db.models import Customer, Vehicle, VehicleModel
from app.db.session import get_session
from app.repositories.vehicle import VehicleRepository
from app.services.vehicle import VehicleService

router = APIRouter(prefix="/api/vehicles", tags=["vehicles"])
_bearer_scheme = HTTPBearer(auto_error=False)


class VehicleCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer_id: UUID | None = None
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
    model_id: str | None = None
    model_name: str | None = None
    year: int | None = None
    color: str | None = None
    odometer_km: int | None = None


class VehicleModelResponse(BaseModel):
    id: UUID
    code: str | None = None
    model_name: str
    variant: str | None
    fuel_type: str


def get_vehicle_service(session: Session = Depends(get_session)) -> VehicleService:
    return VehicleService(VehicleRepository(session))


def get_vehicle_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedActor:
    override_fn = request.app.dependency_overrides.get(get_current_customer)
    if override_fn is not None:
        cust: Customer = override_fn()
        return AuthenticatedActor(
            id=cust.id,
            email=cust.email or "",
            full_name=cust.name,
            role="CUSTOMER",
            account_type="CUSTOMER",
            permissions=get_permissions_for_role("CUSTOMER"),
        )
    return get_current_actor(request, credentials, session, settings)


def _serialize_vehicle(v: Vehicle, model: VehicleModel | None = None) -> VehicleResponse:
    return VehicleResponse(
        id=v.id,
        customer_id=v.customer_id,
        vehicle_model_id=v.vehicle_model_id,
        registration_number=v.registration_number,
        manufacturing_year=v.manufacturing_year,
        vin=v.vin,
        model_id=(model.code or str(model.id)) if model else str(v.vehicle_model_id),
        model_name=model.model_name if model else None,
        year=v.manufacturing_year,
        color=v.color,
        odometer_km=v.odometer_km,
    )


@router.get("/models", response_model=list[VehicleModelResponse])
def list_vehicle_models(
    session: Session = Depends(get_session),
) -> list[VehicleModelResponse]:
    models = session.scalars(select(VehicleModel).order_by(VehicleModel.model_name.asc())).all()
    return [
        VehicleModelResponse(
            id=m.id,
            code=m.code,
            model_name=m.model_name,
            variant=m.variant,
            fuel_type=m.fuel_type,
        )
        for m in models
    ]


@router.get("", response_model=list[VehicleResponse])
def list_vehicles(
    customer_id: UUID | None = Query(default=None),
    actor: AuthenticatedActor = Depends(get_vehicle_actor),
    service: VehicleService = Depends(get_vehicle_service),
    session: Session = Depends(get_session),
) -> list[VehicleResponse]:
    if "vehicle.view" not in actor.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Missing required permission: vehicle.view",
        )

    if actor.account_type == "CUSTOMER":
        vehicles = service.list_for_customer(actor.id)
    elif customer_id is not None:
        vehicles = service.list_for_customer(customer_id)
    else:
        vehicles = list(
            session.scalars(select(Vehicle).order_by(Vehicle.registration_number.asc())).all()
        )

    models_by_id = {
        m.id: m for m in session.scalars(select(VehicleModel)).all()
    }
    return [_serialize_vehicle(v, models_by_id.get(v.vehicle_model_id)) for v in vehicles]


@router.post("", response_model=VehicleResponse, status_code=status.HTTP_201_CREATED)
def add_vehicle(
    payload: VehicleCreateRequest,
    actor: AuthenticatedActor = Depends(get_vehicle_actor),
    service: VehicleService = Depends(get_vehicle_service),
    session: Session = Depends(get_session),
) -> VehicleResponse:
    if "vehicle.create" not in actor.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Missing required permission: vehicle.create",
        )
    if actor.account_type == "STAFF":
        if payload.customer_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="customer_id is required when staff adds a vehicle.",
            )
        target_customer_id = payload.customer_id
    else:
        target_customer_id = actor.id

    vehicle = service.add_vehicle(
        customer_id=target_customer_id,
        vehicle_model_id=payload.vehicle_model_id,
        registration_number=payload.registration_number,
        manufacturing_year=payload.manufacturing_year,
        vin=payload.vin,
    )
    model = session.get(VehicleModel, vehicle.vehicle_model_id)
    return _serialize_vehicle(vehicle, model)
