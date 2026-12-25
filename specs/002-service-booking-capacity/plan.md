# Implementation Plan: 002 — Service Booking & Daily Capacity Management

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/BookingsView.tsx` — Booking list, search/status filters, capacity strip, New Booking modal, and status action buttons (`Check In`, `Cancel`).
  - `src/components/DashboardView.tsx` — Today's General (20) and Repair (5) slot utilization cards.
  - `src/types/dealer.ts` — `Booking`, `BookingStatus`, `ServiceType`, `DailyCapacitySummary`.
- **Planned Updates:**
  - Connect `BookingsView` availability banner to `GET /api/bookings/availability?startDate=...&days=7`.
  - Display backend-returned `suggestedStartDate` as a one-click "Use Suggested Date" button when a multi-day repair slot is full.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/bookings.py`):**
  - `GET /api/bookings/availability`, `POST /api/bookings`, `GET /api/bookings`, `GET /api/bookings/{id}`, `PATCH /api/bookings/{id}/status`
- **Services (`app/services/booking_service.py`):**
  - Transactional slot reservation using `SELECT FOR UPDATE` on `daily_capacity` rows for all dates in the booking range.
  - State machine validator for `BookingStatus` transitions.

## 3. Database Plan (PostgreSQL)
- Tables: `bookings`, `daily_capacity`, `booking_allocations`.
- Constraints: `UNIQUE(booking_number)` on `bookings`; `UNIQUE(service_date, service_type)` on `daily_capacity`; `CHECK (reserved_count <= max_capacity)`.
