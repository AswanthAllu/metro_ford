# P4-03: Reserve parts

- **Phase:** Phase 4 – Inventory management and repair execution
- **Owner:** Dev 2

## User Story
As a Service Manager, I want the system to reserve required parts for approved repairs.

## Acceptance Criteria
1. Parts are checked for compatibility.
2. Parts are checked for availability.
3. Only approved repair items can reserve parts.
4. Reserved quantity is updated (physical stock is not reduced on reservation).
5. Reservation is linked to the Service Order and task.
6. Concurrent reservations cannot exceed available stock.
7. If parts are unavailable, the task is marked `WAITING_FOR_PARTS`.
8. Reservations can be released when work is cancelled or its scope changes.
9. Task creation and parts reservation are performed in one transaction, so approved work cannot be left with tasks but no reservations or reservations but no tasks.
