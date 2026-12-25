# Wave 1 Implementation Summary (Detailed Input & Output)

All **13 Wave 1 tickets** are implemented in `backend/app/` and verified with `pytest` (**19 passed**).

---

### 1. Customer Registration & Authentication (`P0-04`, `P0-05`)

- **`POST /api/auth/register`**
  - **Input (JSON):** `{"name": "Rahul Sharma", "email": "rahul@gmail.com" | null, "password": "MyStrongPassword123"}`
  - **Output (`201 Created`):** `{"id": "<uuid>", "name": "Rahul Sharma", "email": "rahul@gmail.com"}` (`password_hash` is never returned; `409` on duplicate email, `422` on weak password).

- **`POST /api/auth/login`**
  - **Input (JSON):** `{"email": "rahul@gmail.com", "password": "MyStrongPassword123"}`
  - **Output (`200 OK`):** `{"access_token": "<jwt>", "token_type": "bearer"}` (JWT claims: `sub` = customer UUID, `role` = `"CUSTOMER"`; `401` generic error on invalid credentials; `429` on rate-limit exceeded).

- **`GET /api/customers/me`** *(Auth: Bearer JWT)*
  - **Input:** Authorization header (`Bearer <token>`)
  - **Output (`200 OK`):** `{"id": "<uuid>", "name": "Rahul Sharma", "email": "rahul@gmail.com"}`

- **`PATCH /api/customers/me`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"name": "New Name" | null, "email": "new@gmail.com" | null}`
  - **Output (`200 OK`):** `{"id": "<uuid>", "name": "New Name", "email": "new@gmail.com"}`

---

### 2. Customer Vehicle Management (`P1-01`)

- **`GET /api/vehicles/models`**
  - **Input:** None (reference dropdown data)
  - **Output (`200 OK`):** `[{"id": "<uuid>", "model_name": "EcoSport", "variant": "Titanium", "fuel_type": "Petrol"}, ...]`

- **`GET /api/vehicles`** *(Auth: Bearer JWT)*
  - **Input:** Authorization header
  - **Output (`200 OK`):** `[{"id": "<uuid>", "customer_id": "<uuid>", "vehicle_model_id": "<uuid>", "registration_number": "KA01AB1234", "manufacturing_year": 2023, "vin": "..."}]`

- **`POST /api/vehicles`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"vehicle_model_id": "<uuid>", "registration_number": "KA01AB1234", "manufacturing_year": 2023, "vin": "..."}`
  - **Output (`201 Created`):** Created `VehicleResponse` (`409` on duplicate registration/VIN).

- **`PATCH /api/vehicles/{vehicle_id}`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"registration_number": "...", "manufacturing_year": 2024, "vin": "..."}`
  - **Output (`200 OK`):** Updated `VehicleResponse` (`403` if owned by another customer, `404` if not found).

---

### 3. Service Booking, Capacity, Cancellation & Rescheduling (`P1-02`, `P1-03`, `P1-04`)

- **`GET /api/bookings/capacity?booking_date=YYYY-MM-DD`**
  - **Input:** Query param `booking_date` (`date`)
  - **Output (`200 OK`):** `{"general_service_limit": 20, "general_service_available": 18, "repair_limit": 5, "repair_available": 4}`

- **`POST /api/bookings`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"vehicle_id": "<uuid>", "service_type_id": "<uuid>", "booking_date": "2026-12-26T10:00:00", "customer_concern": "Brake noise"}`
  - **Output (`201 Created`):** `{"id": "<uuid>", "customer_id": "<uuid>", "vehicle_id": "<uuid>", "service_type_id": "<uuid>", "booking_date": "...", "customer_concern": "Brake noise", "status": "CONFIRMED"}` (`403` if vehicle not owned, `409` if daily capacity full).

- **`GET /api/bookings`** & **`GET /api/bookings/{booking_id}`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** List or single `BookingResponse` (`403` if owned by another customer).

- **`POST /api/bookings/{booking_id}/cancel`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** `BookingResponse` with `status: "CANCELLED"` (`409` if already checked in).

- **`PATCH /api/bookings/{booking_id}/reschedule`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"booking_date": "2026-12-27T11:00:00"}`
  - **Output (`200 OK`):** Updated `BookingResponse` (`409` if cancelled, checked in, or new date is full).

---

### 4. Repair Estimates & Customer Approval (`P3-04`, `P3-05`)

- **`GET /api/proposals/{proposal_id}`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** `{"id": "<uuid>", "service_order_id": "<uuid>", "revision_no": 1, "items": [...], "estimated_total": "4500.00", "manager_status": "APPROVED", "customer_status": "PENDING"}`

- **`POST /api/proposals/{proposal_id}/decision`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"decision": "APPROVED" | "REJECTED", "reason": "Optional note"}`
  - **Output (`200 OK`):** Updated `ProposalResponse` + persists `Approval` (`PROPOSAL_CUSTOMER`).

---

### 5. Customer Service History & Notifications (`P5-03`, `P5-04`)

- **`GET /api/customers/me/history`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** `[{"booking_id": "<uuid>", "vehicle_id": "<uuid>", "booking_date": "...", "booking_status": "CONFIRMED", "service_order_id": "<uuid>" | null, "service_order_status": "..." | null}]`

- **`GET /api/customers/me/notifications`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** `[{"booking_id": "<uuid>", "message": "Booking <uuid> is currently CONFIRMED.", "booking_date": "..."}]`

---

### 6. AI Booking Assistant & Chat Persistence (`P6-01`, `P6-02`, `P6-03`)

- **`POST /api/chat/sessions`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"title": "Service Inquiry"}`
  - **Output (`201 Created`):** `{"id": "<uuid>", "title": "Service Inquiry"}`

- **`GET /api/chat/sessions`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** `[{"id": "<uuid>", "title": "Service Inquiry"}]`

- **`POST /api/chat/sessions/{session_id}/messages`** *(Auth: Bearer JWT)*
  - **Input (JSON):** `{"message_text": "Can I book a brake check tomorrow?"}`
  - **Output (`201 Created`):** `[customer_message, ai_assistant_message]` (Vertex AI `gemini-3.5-flash-lite` with `thinking_budget=0`, 5s timeout, and 13 controlled backend tools).

- **`GET /api/chat/sessions/{session_id}/messages`** *(Auth: Bearer JWT)*
  - **Output (`200 OK`):** Ordered list of `ChatMessageResponse` (`id`, `session_id`, `sender_type`, `agent_name`, `message_text`, `created_at`).
