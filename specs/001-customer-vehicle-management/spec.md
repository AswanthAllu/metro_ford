# Specification: 001 — Customer & Vehicle Management

**Backlog Reference:** `backlog/B-01-customer-vehicle-management/item.md`
**Architecture Pillar:** 1. End-to-End Customer Journey (`Customer -> Register / Login -> Manage Vehicle`)

## 1. Overview
Provides customer registration/login, profile search and deduplication, Ford vehicle registration against 5 supported models, and complete per-vehicle service history.

## 2. Functional Requirements
- **FR-01 Customer Registration & Deduplication:** Register customers with `fullName`, `phone`, `email`, and `address`. Normalize phone numbers and prevent duplicate customer accounts using phone as the unique matching key.
- **FR-02 Customer/Demo Login:** Support role-based demo switching (`CUSTOMER`, `SERVICE_DESK`, etc.) in the UI, with a migration path to customer phone/email lookup or token auth in FastAPI.
- **FR-03 Ford Vehicle Models:** Maintain 5 seeded Ford models (`vehicle_models` table) with `name`, `yearRange`, `bodyStyle`, and `engineOptions`.
- **FR-04 Vehicle Registration:** Register vehicles linked to `customerId` and `modelId`, enforcing unique `registrationNumber` and `vin`, plus `year`, `color`, and `odometerKm`.
- **FR-05 Vehicle Service History:** Display all past bookings, completed service records, inspection findings, work performed, and replaced parts for a selected vehicle.

## 3. Acceptance Criteria
- Searching by customer name or normalized phone returns matching customers and their vehicles.
- Attempting to register a customer with an existing normalized phone number returns a `409 Conflict` (or links to existing record).
- Attempting to register a duplicate VIN or registration number is rejected.
- Selecting any vehicle displays its chronological service history and warranty status.
