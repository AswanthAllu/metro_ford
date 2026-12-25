# P1-03: Daily booking capacity

- **Phase:** Phase 1 – Customer, vehicle and booking management
- **Owner:** Dev 1

## User Story
As a customer, I want to see available booking capacity before confirming my appointment.

## Acceptance Criteria
1. General Service capacity initially supports 20 bookings per day.
2. Repair capacity initially supports 5 bookings per day.
3. Capacity values are configurable.
4. The system checks available capacity before confirmation.
5. The system prevents overbooking, including concurrent booking requests.
6. Cancelled bookings release their capacity.
7. General Service and Repair use separate pools: 20 General Service bookings per day and 5 Repair bookings per day.
8. A General Service or Repair booking consumes capacity only from its respective pool; one pool becoming full does not reduce the other pool.
9. A Both booking consumes General Service and Repair capacity for their respective scheduled dates. Validate and reserve all required capacity atomically, including every day of a multi-day repair.
10. Allocation validates existing booking reservations without consuming the same capacity twice. Cancellation or rescheduling releases or moves all affected reservations atomically.
