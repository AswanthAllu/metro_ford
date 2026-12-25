# F6-05: Workshop, inspection, and repair experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P2-01`, `P2-02`, `P2-03`, `P2-04`, `P3-01`, `P3-03`, `P4-07`, `P5-02`

## User Story
As a Service Desk user, technician, or Service Manager, I want to review service records and complete my assigned workshop actions so that work progresses with visible approvals and recorded outcomes.

## Acceptance Criteria
1. The workshop presents service records, their current status, vehicle and reported concern, inspection details, proposed repair plan, assigned tasks, and task progress when available.
2. Technicians can submit an inspection with issue details, notes, repair category, estimated duration, and recommended parts.
3. Authorized managers can approve or reject a proposed repair plan, review the details before submission, and see the resulting status or backend error.
4. Staff can assign a technician; technicians can start or complete their tasks and save work notes.
5. A task can record a part as repaired or replaced with quantity and notes, and the UI presents the service result or rejection clearly.
6. Authorized staff can record a completion summary and see the resulting service-record status.
7. Workshop actions are available only where the user's permissions allow them, and all mutations provide an explicit success or failure response.
