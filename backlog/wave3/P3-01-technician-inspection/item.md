# P3-01: Technician inspection

- **Phase:** Phase 3 – Repair inspection, AI analysis and customer approval
- **Owner:** Dev 2

## User Story
As a technician, I want to record detailed vehicle inspection findings so that the Repair Assistant Agent (`REPAIR_ANALYSIS_AGENT`) and Service Manager can evaluate repair requirements accurately.

## Inspection Data Captured
1. Customer-reported problem.
2. Observed symptoms.
3. Physical inspection findings.
4. Conditions under which the problem occurs.
5. Diagnostic test observations.
6. Relevant vehicle details.
7. Previous service history (linked context).
8. Supporting photos or attachments, if required.

## Acceptance Criteria
1. Technician can view vehicle details, customer concerns, and previous service history.
2. Technician can record observed symptoms, physical inspection findings, occurrence conditions, and diagnostic test observations.
3. Technician can record suspected problems separately from confirmed observations.
4. Technician can attach supporting photos or diagnostic files when required.
5. Inspection is linked to the `service_orders` record and technician (`users.id`).
6. `inspections.service_order_id` and `inspections.technician_user_id` are foreign keys; multiple inspections may be recorded for the same service order.
