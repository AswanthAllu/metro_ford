# P3-02: AI repair recommendations (Repair Assistant Agent)

- **Phase:** Phase 3 – Repair inspection, AI analysis and customer approval
- **Owner:** Dev 3
- **Agent Name:** `REPAIR_ANALYSIS_AGENT`

## User Story
As a technician or Service Manager, I want the Repair Assistant Agent (`REPAIR_ANALYSIS_AGENT`) to analyze technician-entered inspection findings and produce a structured repair proposal for Service Manager review.

## AI Agent Responsibilities
1. Analyze technician-entered inspection findings (symptoms, physical findings, occurrence conditions, diagnostic observations, attachments).
2. Consider relevant vehicle information and previous service history.
3. Identify possible causes.
4. Distinguish confirmed observations from suspected faults.
5. Identify missing diagnostic information and recommend further checks when necessary.
6. Propose repair actions and identify required technician skills.
7. Suggest required spare parts and estimate task duration.
8. Prepare estimated repair cost using **backend pricing data** (parts & labour rates; AI never invents authoritative prices).
9. Prepare a structured repair plan (JSON schema) and submit the proposal for Service Manager review.

## Acceptance Criteria
1. Agent receives vehicle details, previous service history, and full inspection data.
2. Agent output strictly conforms to the structured `REPAIR_ANALYSIS_AGENT` JSON schema.
3. Output separates `confirmedObservations` from `suspectedFaults`, lists `possibleCauses`, `missingDiagnosticInfo`, and `recommendedFurtherChecks`.
4. Proposed repair actions include `requiredSkills`, `suggestedParts`, and `estimatedDurationHours`.
5. Backend calculates authoritative `estimatedRepairCost` from parts catalogue unit prices and labour rates.
6. Proposal is submitted with `manager_status = 'MANAGER_REVIEW'` and never auto-approves or creates executable tasks.
7. Chat turn is persisted in `chat_messages` with `agent_name = 'REPAIR_ANALYSIS_AGENT'`.
8. If AI fails or is unavailable, staff can continue with manual assessment.
