# P3-05: Customer repair approval

- **Phase:** Phase 3 – Repair inspection, AI analysis and customer approval
- **Owner:** Dev 2

## User Story
As a customer, I want to approve or reject proposed repairs before chargeable work begins.

## Acceptance Criteria
1. Customer can view the proposed repair plan.
2. Customer can view the estimated cost.
3. Customer can approve or reject the proposal.
4. Customer does not edit the proposed repair items; the only customer decisions are accept or reject for the proposal.
5. Approval is linked to the exact proposal revision.
6. Customer decision and timestamp are stored.
7. Pending approval does not authorize repair execution.
8. A rejected repair proposal cannot become executable chargeable tasks.
9. Each proposal approval references the service order and exact proposal, records exactly one actor, and satisfies the approval-type target constraint in PostgreSQL.
