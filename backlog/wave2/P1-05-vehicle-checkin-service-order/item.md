# P1-05: Vehicle check-in and service order creation

- **Phase:** Phase 1 – Customer, vehicle and booking management
- **Owner:** Dev 1

## User Story
As a Service Desk employee, I want to check in a vehicle and initiate the servicing process.

## Acceptance Criteria
1. Service Desk can retrieve a confirmed booking.
2. Vehicle and customer details are displayed.
3. Odometer reading is captured.
4. Customer concerns are recorded.
5. A Service Order is created.
6. One booking cannot create duplicate Service Orders.
7. Service Order status is updated to `CHECKED_IN`.
8. `service_orders.booking_id` references `bookings.id` and is unique in PostgreSQL, including under concurrent requests.
