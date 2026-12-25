# Specification: 004 — Repair Servicing Workflow & Repair Assistant Agent

**Backlog Reference:** `backlog/wave3/P3-01-technician-inspection/item.md`, `backlog/wave3/P3-02-ai-repair-recommendations/item.md`, `backlog/wave4/P3-03-manager-proposal-review/item.md`
**Architecture Pillar:** 3. Repair Servicing Workflow & 7. Vehicle Inspection + AI-Powered Repair Analysis (`REPAIR_ANALYSIS_AGENT`)

## 1. Overview
Governs vehicle inspection data capture, AI-powered repair analysis by `REPAIR_ANALYSIS_AGENT`, backend cost estimation, Service Manager & Customer approval gates, parts/warranty verification, and final Manager review.

## 2. Functional Requirements
- **FR-01 Rich Technician Inspection Capture:** Capture `customerReportedProblem`, `observedSymptoms`, `physicalInspectionFindings`, `occurrenceConditions`, `diagnosticTestObservations`, `supportingAttachments`, plus linked vehicle details and previous service history.
- **FR-02 Repair Assistant Agent (`REPAIR_ANALYSIS_AGENT`):**
  - Analyze all technician inspection inputs alongside vehicle details and service history.
  - Identify `possibleCauses` and explicitly separate `confirmedObservations` from `suspectedFaults`.
  - Flag `missingDiagnosticInfo` and `recommendedFurtherChecks` when diagnostic data is incomplete.
  - Propose `repairActions` with `requiredSkills`, `suggestedPartIds`, and `estimatedDurationHours`.
  - Generate a structured repair plan submitted for Service Manager review (`MANAGER_REVIEW`).
- **FR-03 Authoritative Backend Pricing:** Backend computes `estimatedTotal` from `parts.unit_price` and standard labour rates; AI-generated numbers are never treated as authoritative.
- **FR-04 Dual Approval Gate (Manager + Customer):**
  - **Manager Approval:** Service Manager reviews, edits, approves, rejects, or requests re-inspection.
  - **Customer Approval:** Customer authorizes chargeable repair items on the exact proposal revision before executable tasks are created.
- **FR-05 Final Manager Review:** After technician task submission (`PENDING_APPROVAL`) and actual parts consumption, Manager performs final quality review to close the Service Order.

## 3. Acceptance Criteria
- `REPAIR_ANALYSIS_AGENT` never auto-approves repairs or creates executable `service_tasks`.
- Every `REPAIR_ANALYSIS_AGENT` interaction is persisted in `chat_messages` with `agent_name = 'REPAIR_ANALYSIS_AGENT'`.
- Warranty status is derived strictly from stored coverage dates; missing records display as unknown/not covered.
- Manual inspection and repair proposal creation continue to work if the AI provider is unavailable.
