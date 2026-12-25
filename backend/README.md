# Backend foundation

The backend exposes a database readiness check at `GET /api/health` and OpenAPI documentation at `/docs`. It contains the 15 SQLAlchemy models defined in P0-01; it does not create tables or run migrations. Authentication and feature endpoints are not implemented yet.

## Setup

Requires Python 3.12+ and access to a PostgreSQL database. From the `backend` directory:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[test]"
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `.env` to your PostgreSQL connection URL, using the `postgresql+psycopg` driver. Do not commit credentials. Optionally set `GEMINI_API_KEY`; its presence is reported by the health endpoint, but no AI integration is implemented.

```powershell
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

`GET /api/health` returns 200 when a `SELECT 1` succeeds and 503 when the database cannot be reached. The application does not create or alter the database.

## Tests

```powershell
.\.venv\Scripts\python -m pytest
```

Tests compile PostgreSQL schema definitions and mock readiness checks; they do not prove that the schema has been applied or test constraints against a running server. Database migrations and live constraint tests remain future P0-01 work.
