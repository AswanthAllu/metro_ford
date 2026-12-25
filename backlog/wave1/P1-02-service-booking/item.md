# P1-02: Service booking

- **Phase:** Phase 1 – Customer, vehicle and booking management
- **Owner:** Dev 1

## User Story
As a customer, I want to book general servicing or repair for my vehicle.

## Acceptance Criteria
1. Customer can select a registered vehicle.
2. Customer can select General Servicing, Repair, or Both.
3. Customer can select a preferred date.
4. Repair bookings can capture a customer-reported repair category or concern.
5. The system validates required fields.
6. A successful booking uses its UUID `id` as the unique booking reference.
7. Customer can view booking details.
8. Service Desk can create bookings on behalf of customers.
9. Each booking references its customer, vehicle and service type through `customer_id`, `vehicle_id` and `service_type_id`; validate that the selected vehicle belongs to the customer.
10. A successfully created booking is assigned `CONFIRMED` status.
11. The service type model represents Both and preserves both requested services through booking, capacity validation and downstream scheduling.
12. Record booking creation time and process eligible bookings first come, first served, with a deterministic tie-breaker for identical timestamps.
