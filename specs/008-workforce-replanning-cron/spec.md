# Specification: 008 — Cron Job – Workforce Re-planning

**Backlog Reference:** `backlog/B-08-workforce-replanning-cron/item.md`
**Architecture Pillar:** 7. Cron Job – Workforce Re-planning (`Analyze Pending Tasks, Technician Skills & Workload -> Generate Schedule Proposal -> Notify Service Manager -> Approved? (Yes -> Update Assignments; No -> Regenerate Proposal)`)

## 1. Overview
Introduces an automated scheduled job that periodically analyzes pending/unassigned service tasks, technician skill categories, and current active workloads to propose balanced technician re-assignments for Service Manager approval.

## 2. Functional Requirements
- **FR-01 Scheduled Analysis:** Triggered via Cloud Scheduler (e.g., every 30 minutes or start-of-shift) against a secured internal FastAPI endpoint (`POST /api/internal/cron/workforce-replan`).
- **FR-02 Workload & Skill Balancing:** Inspect all `ASSIGNED` / pending tasks and active technicians (`skillCategories`, current active task count, bay availability) to compute optimal re-assignments.
- **FR-03 Schedule Proposal & Notification:** Save a `ScheduleProposal` (`PENDING_REVIEW`) and surface a notification in the Service Manager's Dashboard and Workshop views without altering live `service_tasks` assignments.
- **FR-04 Approval / Rejection Loop:**
  - If **Approved**: atomically update `service_tasks.technician_id` for all proposed re-assignments and mark proposal `APPROVED`.
  - If **Rejected**: mark proposal `REJECTED` with manager feedback, leaving current assignments untouched so the next cycle/regeneration can produce an updated proposal.

## 3. Acceptance Criteria
- Cron execution never mutates `service_tasks.technician_id` directly.
- Service Manager sees pending schedule proposals and can Approve or Reject them.
- Approved proposals update technician assignments in a single database transaction.
