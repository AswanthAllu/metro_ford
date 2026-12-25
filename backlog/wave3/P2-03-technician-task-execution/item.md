# P2-03: Technician task execution

- **Phase:** Phase 2 – General servicing and technician management
- **Owner:** Dev 2

## User Story
As a technician, I want to perform assigned servicing tasks and update their progress.

## Acceptance Criteria
1. Technician can view assigned tasks.
2. Technician can start a task.
3. Technician can update its progress.
4. Technician can record work performed.
5. Technician can record actual parts used.
6. Technician can submit completed tasks for manager review.
7. Submitted tasks move to `PENDING_APPROVAL`.
8. Each task has a unique, immutable human-readable display code, such as `TASK-000001`, returned in task responses and shown in task lists and details. It is for display, not authentication or authorization.
9. Generate codes for every task creation path, including general service, repair and inspection, with database-enforced uniqueness and safe concurrent creation. Backfill existing tasks during migration; retain UUID `id` for API paths and database relationships.
10. Test code generation, concurrent uniqueness, migration backfill and stability across task updates and status changes.
