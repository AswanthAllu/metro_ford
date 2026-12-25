# F6-03: Booking and vehicle check-in experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P1-02`, `P1-03`, `P1-04`, `P1-05`

## User Story
As a Service Desk user, I want to create and manage bookings and check vehicles in so that each visit moves from its appointment into an active service record.

## Acceptance Criteria
1. The booking screen displays booking reference, customer, vehicle, service type, scheduled date, and current status.
2. The booking form lets staff select a customer and that customer's vehicle, choose the supported service type and date, and enter a repair concern when needed.
3. The form presents validation errors and booking-capacity conflicts returned by the service; when an alternative date is suggested, the user can review it before retrying.
4. Staff can request supported booking status transitions and receive a clear success or error result.
5. Checking in a booking collects odometer reading, reported concern, and initial notes; on success, the UI opens the newly created service record in the workshop.
6. The screen communicates loading, empty, validation, and server-error states without silently discarding form input.
