# P5-01: Service Manager dashboard

- **Phase:** Phase 5 – Manager dashboard and final service completion
- **Owner:** Dev 3

## User Story
As a Service Manager, I want to monitor all active service orders and workshop operations.

## Acceptance Criteria
1. Display active Service Orders.
2. Display vehicle and service information.
3. Display pending manager approvals.
4. Display pending customer approvals.
5. Display technician workload.
6. Display tasks waiting for parts.
7. Display tasks under rework.
8. Allow managers to open individual Service Orders.
9. Display booking counts and pending and completed work, with bookings, technician workload, availability and daily schedules available to the manager.
10. Expose manager-authorized endpoints:
	- `GET /api/manager/dashboard` for booking counts and pending and completed work.
	- `GET /api/manager/bookings` and `GET /api/manager/bookings/{id}` for bookings and their details.
	- `GET /api/manager/technicians` and `GET /api/manager/technicians/workload` for technicians and workload.
	- `GET /api/manager/availability` and `GET /api/manager/schedule` for available slots and daily schedules.
	- `POST /api/manager/allocations` for validated technician allocations.
	- `GET /api/manager/service-orders` and `GET /api/manager/service-orders/{id}/tasks` for orders and their tasks.
	- `PATCH /api/manager/tasks/{id}/status` for authorized task status updates.
	- `GET /api/manager/approvals` and `POST /api/manager/approvals/{id}` for pending approvals and approve or reject decisions.
11. Task status updates enforce valid workflow transitions. Approval decisions follow P2-04, including rejection reasons and the prohibition on self-approval.
12. Availability, schedule and workload responses reflect persisted bookings and assignments; allocation requests use the validation rules in P2-02 and P1-03.
