# P2-04: Manager task approval

- **Phase:** Phase 2 – General servicing and technician management
- **Owner:** Dev 2

## User Story
As a Service Manager, I want to review completed technician tasks.

## Acceptance Criteria
1. Manager can view submitted tasks.
2. Manager can approve completed work.
3. Manager can reject work with a reason.
4. Rejected tasks return to `IN_PROGRESS` or `REWORK_REQUIRED`.
5. Technician can view rejection comments.
6. Approval decisions are recorded with actor and timestamp.
7. Technician cannot approve their own task.
8. Each task approval references the service order and task, records exactly one actor, and satisfies the approval-type target constraint in PostgreSQL.
