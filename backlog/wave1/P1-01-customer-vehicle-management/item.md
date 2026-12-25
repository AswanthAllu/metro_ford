# P1-01: Customer and vehicle management

- **Phase:** Phase 1 – Customer, vehicle and booking management
- **Owner:** Dev 1

## User Story
As a customer or Service Desk employee, I want to maintain customer and vehicle information.

## Acceptance Criteria
1. Create and update customer records.
2. Add and update vehicle details.
3. Store registration number, model and year.
4. Associate vehicles with their owners.
5. Prevent invalid ownership relationships.
6. Display a customer's registered vehicles.
7. Store `vehicles.customer_id` and `vehicles.vehicle_model_id` as foreign keys to the owner and vehicle model.
8. Enforce unique vehicle registration numbers in PostgreSQL.
