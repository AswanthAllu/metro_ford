# Implementation Plan: 001 — Customer & Vehicle Management

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/CustomersVehiclesView.tsx` — Customer search, "Add Customer" modal, "Register Vehicle" form, and Vehicle Profile + Service History drawer/panel.
  - `src/App.tsx` — Global `addCustomerOpen` modal trigger and `role` selector (`CUSTOMER` / `SERVICE_DESK`).
  - `src/types/dealer.ts` — `Customer`, `Vehicle`, `VehicleModel` interfaces.
- **Planned Updates:**
  - Replace direct `createCustomer` / `createVehicle` calls from `src/services/dealerStore.ts` with typed API client calls (`src/services/apiClient.ts`) targeting FastAPI endpoints, while retaining optimistic/local fallback if offline.
  - Add Customer Login/Lookup selector when `role === 'CUSTOMER'` so a customer sees only their own vehicles and bookings.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/customers.py`, `app/api/vehicles.py`):**
  - `POST /api/customers`, `GET /api/customers?q=`, `GET /api/customers/{id}`, `GET /api/customers/{id}/vehicles`
  - `GET /api/vehicle-models`, `POST /api/vehicles`, `GET /api/vehicles`, `GET /api/vehicles/{id}`, `GET /api/vehicles/{id}/service-history`
- **Services (`app/services/customer_service.py`):**
  - Phone normalization (`normalize_phone`) and duplicate check.
  - VIN (17-char uppercase) and registration number validation.

## 3. Database Plan (PostgreSQL)
- Tables: `customers`, `vehicle_models`, `vehicles`.
- Constraints: `UNIQUE(normalized_phone)` on `customers`; `UNIQUE(registration_number)` and `UNIQUE(vin)` on `vehicles`; FK `vehicles.customer_id -> customers.id`.
