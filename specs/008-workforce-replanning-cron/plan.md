# Implementation Plan: 008 — Cron Job – Workforce Re-planning

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/DashboardView.tsx` — Technician workload overview section (visible to `SERVICE_MANAGER`).
  - `src/components/WorkshopView.tsx` — Technician task assignment panel.
- **Planned Updates:**
  - Add a **Workforce Re-planning Proposal** notification banner/card in `DashboardView.tsx` and `WorkshopView.tsx` (visible when `role === 'SERVICE_MANAGER'`).
  - Display proposed task re-assignments (Task ID, Category, Current Tech -> Proposed Tech, Workload Delta) with **Approve & Apply** and **Reject** actions.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/workforce.py`):**
  - `POST /api/internal/cron/workforce-replan` (protected by Cloud Scheduler OIDC / internal token)
  - `GET /api/workforce/proposals?status=PENDING_REVIEW`
  - `POST /api/workforce/proposals/{id}/review` (`APPROVED` | `REJECTED`)
- **Services (`app/services/replanning_service.py`):**
  - Load-balancing algorithm matching `skillCategories` and minimizing max active tasks per technician.

## 3. Database Plan (PostgreSQL)
- Table: `workforce_proposals` (`id`, `status`, `proposed_changes` JSONB, `created_at`, `reviewed_by`, `reviewed_at`, `rejection_notes`).
