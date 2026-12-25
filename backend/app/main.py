import os
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db.database import DATABASE_URL
from app.routers import portal

load_dotenv()

app = FastAPI(title="Metro Ford Service API", version="1.0.0")

cors_origin = os.getenv("CORS_ORIGIN", "http://localhost:5173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[cors_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "metro-ford-backend",
        "databaseEngine": "postgresql",
        "databaseConfigured": bool(DATABASE_URL),
        "aiConfigured": bool(os.getenv("GEMINI_API_KEY")),
    }


app.include_router(portal.router)
