# F6-04: Customer and vehicle management experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P0-04`, `P1-01`

## User Story
As a Service Desk user, I want to find customers and manage their vehicle records so that bookings and service work use accurate ownership information.

## Acceptance Criteria
1. The customer and vehicle screen presents customer records and their associated vehicles, including vehicle registration and model details.
2. Staff can create a customer using the supported contact fields and see validation or duplicate-record errors returned by the service.
3. Staff can add a vehicle to a selected customer using the supported model, registration, VIN, year, color, and odometer fields.
4. Vehicle creation keeps the selected customer association visible and reports service errors without implying that an unsuccessful save succeeded.
5. The screen provides understandable empty and loading states when no customers or vehicles are available.
