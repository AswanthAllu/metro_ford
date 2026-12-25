# API Contracts: 005 — Technician Lifecycle & Task Execution

## `POST /api/services/{id}/assign`
Request: `{ "categoryId": "brakes", "technicianId": "tech_optional_override" }`
Response (`201 Created`): `{ "data": { "taskId": "task_...", "technicianId": "tech_3", "status": "ASSIGNED" } }`

## `PATCH /api/tasks/{id}/status`
Request: `{ "status": "PENDING_APPROVAL", "workNotes": "Replaced front brake pads and bled brake fluid." }`
Response (`200 OK`): `{ "data": { "id": "task_...", "status": "PENDING_APPROVAL" } }`

Request (Manager Rejection): `{ "status": "IN_PROGRESS", "rejectionReason": "Please re-check rear brake caliper torque." }`
Response (`200 OK`): `{ "data": { "id": "task_...", "status": "IN_PROGRESS" } }`
