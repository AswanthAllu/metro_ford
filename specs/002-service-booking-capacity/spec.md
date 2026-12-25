# Specification: 002 — Service Booking & Daily Capacity Management

**Backlog Reference:** `backlog/B-02-service-booking-capacity/item.md`
**Architecture Pillar:** 1. End-to-End Customer Journey (`Select Service Type -> Select Preferred Date -> Check Daily Capacity -> Book & Confirm Service -> Booking Confirmed`)

## 1. Overview
Manages service bookings for registered Ford vehicles across two independent daily capacity pools (**20 General Service/day** and **5 Repair/day**) with atomic multi-day repair slot reservation.

## 2. Functional Requirements
- **FR-01 Service Types:** Support `GENERAL` (default 1 day) and `REPAIR` (1–3+ consecutive days).
- **FR-02 Daily Capacity Pools:** Track `generalCapacity = 20` and `repairCapacity = 5` per date (`YYYY-MM-DD`) within the booking window.
- **FR-03 Atomic Multi-Day Repair Allocation:** For a `REPAIR` booking spanning `durationDays`, reserve 1 repair slot on every consecutive day in a single database transaction. If any day lacks capacity, reject the entire request and return `suggestedStartDate`.
- **FR-04 Concurrency Protection:** Prevent race conditions on the final available slot using PostgreSQL row-level locking (`SELECT ... FOR UPDATE` on `daily_capacity`).
- **FR-05 Booking Lifecycle & Search:** Generate unique `bookingNumber` (e.g., `BK-YYYYMMDD-XXX`), store `source` (`STAFF` | `AI_ASSISTANT`), support search by booking number/customer/vehicle/date, and enforce valid status transitions (`CONFIRMED` -> `CHECKED_IN` -> `IN_PROGRESS` -> `COMPLETED`, or `CONFIRMED` -> `CANCELLED`).

## 3. Acceptance Criteria
- General bookings fail with `409 Conflict` when 20 slots are already reserved for that date.
- Repair bookings fail with `409 Conflict` and suggest the earliest open start date if any day in `[startDate, startDate + durationDays - 1]` is full.
- Cancelling a `CONFIRMED` booking releases all its reserved daily capacity slots.
