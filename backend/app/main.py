from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.bookings import router as bookings_router
from app.api.chat import router as chat_router
from app.api.customers import router as customers_router
from app.api.health import router as health_router
from app.api.inventory import router as inventory_router
from app.api.proposals import router as proposals_router
from app.api.vehicles import router as vehicles_router
from app.api.workshop import router as workshop_router

app = FastAPI(title="Dealer Service API", version="0.1.0")
app.include_router(health_router, prefix="/api")
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(customers_router)
app.include_router(vehicles_router)
app.include_router(bookings_router)
app.include_router(proposals_router)
app.include_router(inventory_router)
app.include_router(workshop_router)
app.include_router(chat_router)


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": exc.status_code, "message": exc.detail}},
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": 422,
                "message": "Request validation failed",
                "details": [
                    {"location": list(error["loc"]), "message": error["msg"]}
                    for error in exc.errors()
                ],
            }
        },
    )
