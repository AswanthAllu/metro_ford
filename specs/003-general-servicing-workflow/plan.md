# Implementation Plan: 003 — General Servicing Workflow

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/App.tsx` — Check-In modal (`checkInBookingId`, `checkInOdo`, `checkInConcern`, `checkInNotes`) and `handleCheckInSubmit`.
  - `src/components/WorkshopView.tsx` — Service record detail panel, task assignment, and completion controls.
  - `src/types/dealer.ts` — `ServiceRecord`, `ServiceTask`, `Technician`.
- **Planned Updates:**
  - Extend `ServiceRecord` / `ServiceTask` UI in `WorkshopView.tsx` with a structured General Service Checklist (`oilFilter`, `acCleaning`, `carWash`, `generalCheckup`) when `serviceType === 'GENERAL'`.
  - Add explicit **Manager Approval** action button for `SERVICE_MANAGER` role before closing a General Service record.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/services.py`):**
  - `POST /api/services/check-in`
  - `POST /api/services/{id}/general-checklist`
  - `POST /api/services/{id}/manager-close`
- **Services (`app/services/service_workflow.py`):**
  - Atomic check-in transaction (update `bookings.status`, insert `service_records`, update `vehicles.odometer_km`).
  - Auto-assign `GENERAL` mechanic using workload balancing.

## 3. Database Plan (PostgreSQL)
- Tables: `service_records`, `service_tasks`.
- Constraints: `UNIQUE(booking_id)` on `service_records`; `general_checklist` JSONB column on `service_records`.
