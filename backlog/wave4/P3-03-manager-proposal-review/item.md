# P3-03: Service Manager proposal review

- **Phase:** Phase 3 – Repair inspection, AI analysis and customer approval
- **Owner:** Dev 2

## User Story
As a Service Manager, I want to review AI-generated repair recommendations before sending them to customers.

## Acceptance Criteria
1. Manager can view inspection findings.
2. Manager can view AI recommendations.
3. Manager can modify proposed repair items.
4. Manager can remove unnecessary recommendations.
5. Manager can add additional repair items.
6. Manager can approve, reject or request re-inspection.
7. Manager approval is recorded.
8. Proposal cannot proceed to customer authorization without manager approval.
9. Each proposal approval references the service order and proposal, records exactly one actor, and satisfies the approval-type target constraint in PostgreSQL.
