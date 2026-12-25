# Implementation Plan: 005 — Technician Lifecycle & Task Execution

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/WorkshopView.tsx` — Technician selector, `recommendTechnician` badge, Start/Submit task buttons, work notes input, and parts usage logger.
  - `src/components/ui/statusStyles.ts` — Badge styles for task statuses.
  - `src/types/dealer.ts` — `TaskStatus`, `ServiceTask`, `Technician`.
- **Planned Updates:**
  - Update `TaskStatus` in `src/types/dealer.ts` from `'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED'` to `'ASSIGNED' | 'IN_PROGRESS' | 'PENDING_APPROVAL' | 'CLOSED'`.
  - Add status badge styling in `statusStyles.ts` for `PENDING_APPROVAL` (amber) and `CLOSED` (emerald).
  - Add "Submit for Approval" (Technician) and "Approve / Reject Task" (Service Manager) buttons in `WorkshopView.tsx`.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/technicians.py`, `app/api/tasks.py`):**
  - `GET /api/technicians`, `GET /api/technicians/availability`, `POST /api/services/{id}/assign`
  - `GET /api/technicians/{id}/tasks`, `PATCH /api/tasks/{id}/status`, `POST /api/tasks/{id}/parts`
- **Services (`app/services/task_service.py`):**
  - Deterministic workload sorter + state transition guard (`ASSIGNED -> IN_PROGRESS -> PENDING_APPROVAL -> CLOSED | IN_PROGRESS`).

## 3. Database Plan (PostgreSQL)
- Tables: `technicians`, `service_tasks`.
- Constraints: `CHECK (status IN ('ASSIGNED', 'IN_PROGRESS', 'PENDING_APPROVAL', 'CLOSED'))`.
