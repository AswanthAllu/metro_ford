# Metro Ford Service – Dealer Service Booking Management System

Production-quality MVP for managing a single-brand Ford dealership service center: bookings (20 General Service + 5 Repair slots/day, 3-day advance window, multi-day consecutive repair reservations), vehicle check-in, inspections, AI-assisted repair proposals, manager approval, intelligent technician assignment (5 General + 5 Repair technicians), parts inventory with idempotent replacement deduction, and internal staff chat.

## Architecture
- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 (`frontend/`) communicating with FastAPI via a centralized `apiRequest` client (`frontend/src/services/apiClient.ts`) and `/api/dealer/workspace`.
- **Backend:** FastAPI + SQLAlchemy 2.0 + Alembic (`backend/`) with PostgreSQL as the single authoritative persistence layer.
- **AI Agents:** Vertex AI (`google-genai`) `BookingAgent` with `BookingAgentTools` and an explicit `[DEMO MODE]` grounded in live PostgreSQL capacity/inventory queries when `VERTEX_PROJECT_ID` is unset.

## Local Setup & Commands

1. **Start PostgreSQL (Docker Desktop must be running):**
   ```bash
   docker compose up -d
   ```
2. **Configure Backend Environment:**
   ```bash
   cp backend/.env.example backend/.env
   ```
3. **Run Alembic Migrations & Seed Data:**
   ```bash
   cd backend
   .venv/Scripts/alembic upgrade head
   .venv/Scripts/python -m app.seed.seed_data
   ```
4. **Start Backend & Frontend:**
   ```bash
   # Terminal 1 (Backend on :4000)
   cd backend
   .venv/Scripts/uvicorn app.main:app --host 0.0.0.0 --port 4000

   # Terminal 2 (Frontend on :5173)
   cd frontend
   npm run dev
   ```
5. **Run Tests:**
   ```bash
   # Backend
   backend/.venv/Scripts/python -m pytest -q backend/tests

   # Frontend
   cd frontend && npx tsc --noEmit && npm run build
   ```

## Demo Credentials (Development Seed)
All seeded accounts use password `Ford@2026!` (override via `DEMO_SEED_PASSWORD`):
- **Admin:** `admin@metroford.com`
- **Service Desk:** `desk@metroford.com`
- **Service Manager:** `manager@metroford.com`
- **Inventory Manager:** `inventory@metroford.com`
- **Technicians (10 total):** `amit.gs@metroford.com`, `suresh.gs@metroford.com`, ..., `vikram.rep@metroford.com`
- **Sample Customer:** `aarav.sharma@example.com`

## Future Scope (Excluded from Current MVP)
- Vehicle warranty management & individual part warranty tracking
- Technician leave management
- Vehicle pickup & drop services
- Advanced rescheduling & analytics
