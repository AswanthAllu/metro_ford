# P3-06: Revised repair proposal

- **Phase:** Phase 3 – Repair inspection, AI analysis and customer approval
- **Owner:** Dev 2

## User Story
As a Service Manager, I want to create a revised proposal when additional repair requirements are discovered.

## Acceptance Criteria
1. A revised proposal gets a new revision number.
2. Previous proposals remain available.
3. New repair items are identified.
4. Revised estimates are calculated.
5. Customer approval is obtained for new chargeable work.
6. Tasks are created only for the applicable customer-approved items.
7. `repair_proposals.service_order_id` references `service_orders.id`, and PostgreSQL enforces unique (`service_order_id`, `revision_no`) pairs.
