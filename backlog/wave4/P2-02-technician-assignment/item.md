# P2-02: Technician assignment

- **Phase:** Phase 2 – General servicing and technician management
- **Owner:** Dev 2

## User Story
As a Service Manager, I want to assign suitable technicians to servicing tasks.

## Acceptance Criteria
1. System identifies users with role `TECHNICIAN`.
2. System checks technician skills.
3. System checks current workload.
4. Authorized users can manually assign technicians.
5. Assignment is associated with the service task.
6. Technician can view assigned tasks.
7. `service_tasks.assigned_user_id` references `users.id`; do not introduce a separate technician identity table.
8. Initially configure 10 technicians: 5 for General Service and 5 for Repair. Match assignments to the skills and service category required by the work.
9. Process eligible bookings in first-come, first-served order using booking creation time and a deterministic tie-breaker; record the allocation against the booking, vehicle, technician and scheduled dates.
10. A Repair technician may work on at most one vehicle per day, including each day of a multi-day repair. Prevent overlapping assignments and double booking across all active work.
11. The Python backend validates FCFS priority, daily capacity, technician skills and availability before saving an allocation. Validate and persist changes atomically so concurrent requests cannot overbook or double-book.
12. Reject invalid or conflicting allocations with a clear reason and leave existing reservations and assignments unchanged. An AI recommendation does not bypass validation.
