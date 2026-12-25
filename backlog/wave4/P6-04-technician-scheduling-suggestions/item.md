# P6-04: Generate technician scheduling suggestions

- **Phase:** Phase 6 – AI assistant, chat history and workforce scheduling
- **Owner:** Dev 3

## User Story
As a Service Manager, I want the system to suggest technician assignments based on skills and workload.

## Acceptance Criteria
1. System identifies unassigned tasks.
2. System checks required skills.
3. System checks technician availability.
4. System considers current workload.
5. System excludes tasks blocked by missing parts or pending approvals.
6. System generates assignment suggestions.
7. Suggestions include the reason for selecting a technician.
8. Manager can approve or reject suggestions.
9. Existing active assignments are not changed automatically.
10. Interpret the customer request as General Service, Repair, or Both and estimate the service duration in days.
11. Use backend availability and technician workload tools to recommend suitable dates and skilled technicians for the requested work, including each required service for Both.
12. Send the proposed dates, duration and technician assignments to the Python backend for validation and persistence; recommendations alone do not reserve capacity or create assignments.
13. If the backend rejects a recommendation because availability, capacity or FCFS priority changed, surface the reason and obtain a fresh recommendation rather than saving a conflicting allocation.
