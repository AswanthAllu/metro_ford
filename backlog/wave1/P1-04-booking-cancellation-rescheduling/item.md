# P1-04: Booking cancellation and rescheduling

- **Phase:** Phase 1 – Customer, vehicle and booking management
- **Owner:** Dev 1

## User Story
As a customer, I want to cancel or reschedule my booking when necessary.

## Acceptance Criteria
1. Customer can cancel a booking before its booking date/time, unless the vehicle has already been checked in.
2. Customer can request a new booking date before the original booking date/time.
3. The system checks capacity before confirming rescheduling.
4. Cancellation releases the original booking allocation exactly once.
5. Booking changes are recorded.
6. A vehicle already checked in cannot be cancelled through normal booking cancellation.
