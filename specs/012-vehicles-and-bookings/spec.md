# Feature Specification: Customer Vehicle Management & Service Booking

**Feature Branch**: `branch_wave_1`
**Created**: 2026-12-25
**Status**: Draft
**Backlog Items**: `P1-01`, `P1-02`

## User Scenarios & Testing

### User Story 1 - Customer Vehicle Management (Priority: P1)
As an authenticated customer, I want to add, view, and update my own vehicles so that I can manage my fleet and book services.

**Acceptance Scenarios**:
1. **Given** an authenticated customer, **When** `POST /api/vehicles` is called with `vehicle_model_id`, `registration_number`, optional `manufacturing_year` and `vin`, **Then** a vehicle is created owned by the customer (`201 Created`).
2. **Given** a duplicate `registration_number`, **When** `POST /api/vehicles` is called, **Then** `409 Conflict` is returned.
3. **Given** an authenticated customer, **When** `GET /api/vehicles` is called, **Then** only that customer's vehicles are returned.
4. **Given** a vehicle owned by another customer, **When** `PATCH /api/vehicles/{vehicle_id}` is called, **Then** `403 Forbidden` is returned.

### User Story 2 - Service Booking (Priority: P1)
As an authenticated customer, I want to book a service for my registered vehicle so that my appointment is confirmed.

**Acceptance Scenarios**:
1. **Given** an authenticated customer and their own vehicle, **When** `POST /api/bookings` is called with `vehicle_id`, `service_type_id`, `booking_date`, and optional `customer_concern`, **Then** a booking is created with status `CONFIRMED` (`201 Created`).
2. **Given** a `vehicle_id` not owned by the customer, **When** `POST /api/bookings` is called, **Then** `403 Forbidden` is returned.
3. **Given** an authenticated customer, **When** `GET /api/bookings` or `GET /api/bookings/{booking_id}` is called, **Then** only their own bookings are accessible.
