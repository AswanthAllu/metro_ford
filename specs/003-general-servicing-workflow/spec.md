# Specification: 003 — General Servicing Workflow

**Backlog Reference:** `backlog/B-03-general-servicing-workflow/item.md`
**Architecture Pillar:** 2. General Servicing Workflow (`Service Desk Check-in -> Assign Mechanic -> Perform General Service (Complete Checklist) -> Manager Approval -> Update Service Record & Close -> Service Completed & History Updated`)

## 1. Overview
Covers the complete operational lifecycle for `GENERAL` service bookings (oil/filter change, AC cleaning, car wash, general check-up) from check-in through mechanic checklist execution and Service Manager sign-off.

## 2. Functional Requirements
- **FR-01 Service Desk Check-In:** Check in a `CONFIRMED` booking, capture current `odometerKm`, `reportedConcern`, and `initialNotes`, create a `ServiceRecord`, and transition booking to `CHECKED_IN`.
- **FR-02 Assign Mechanic:** Assign an active `GENERAL` technician with the lowest active task count.
- **FR-03 General Service Checklist:** Mechanic executes standard general service checklist items (Oil & Filter, AC Cleaning, Car Wash, General Check-up) and records optional parts used.
- **FR-04 Manager Approval Gate:** After the mechanic submits the completed checklist (`PENDING_APPROVAL`), the Service Manager reviews and approves closure.
- **FR-05 Close & History Update:** Upon Manager approval, mark the `ServiceRecord` and `Booking` as `COMPLETED`, record `completedAt`, and update the vehicle's odometer and service history.

## 3. Acceptance Criteria
- Only `CONFIRMED` bookings can be checked in; each booking creates at most one `ServiceRecord`.
- General service cannot be marked `COMPLETED` until checklist items are completed and Service Manager approves.
- Vehicle `odometerKm` and service history reflect the closed general service immediately.
