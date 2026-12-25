# Implementation Plan: 004 — Repair Servicing Workflow & Manager Approval

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/WorkshopView.tsx` — Inspection form, Warranty & Parts check card, Service Manager Approval/Rejection controls, Task Assignment, and Completion view.
  - `src/components/AssistantView.tsx` — `SERVICE_ASSISTANCE` chat proposal card that links to `serviceRecordId`.
  - `src/types/dealer.ts` — `Inspection`, `RepairPlanStatus`, `RepairCategoryId`, `WarrantyRecord`.
- **Planned Updates:**
  - Add a visible "Re-Inspect / Update Plan" action in `WorkshopView.tsx` when `repairPlanStatus === 'REJECTED'`.
  - Add a "Final Manager Review" panel in `WorkshopView.tsx` for tasks in `PENDING_APPROVAL` before calling `completeServiceRecord`.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/services.py`, `app/api/warranties.py`):**
  - `POST /api/services/{id}/inspections`
  - `POST /api/services/{id}/repair-plan/review` (approve/reject)
  - `GET /api/vehicles/{id}/warranties`, `GET /api/warranties/check`
  - `POST /api/services/{id}/final-approval`
- **Services (`app/services/repair_service.py`):**
  - Validate repair category, check part compatibility & stock, evaluate warranty dates, and reserve extra repair slots atomically on approval if needed.

## 3. Database Plan (PostgreSQL)
- Tables: `inspections`, `repair_categories`, `warranties`, `service_tasks`.
- Constraints: FK `inspections.service_record_id -> service_records.id`, `inspections.category_id -> repair_categories.id`.
