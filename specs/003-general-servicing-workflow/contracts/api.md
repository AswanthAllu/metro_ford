# API Contracts: 003 — General Servicing Workflow

## `POST /api/services/check-in`
Request:
```json
{
  "bookingId": "bk_101",
  "odometerKm": 32400,
  "reportedConcern": "Periodic 30,000 km general service",
  "initialNotes": "Customer requested AC vent cleaning"
}
```
Response (`201 Created`): `{ "data": { "serviceRecord": { "id": "sr_...", "status": "CHECKED_IN" } } }`

## `POST /api/services/{id}/manager-close`
Request: `{ "approved": true, "managerNotes": "Checklist verified." }`
Response (`200 OK`): `{ "data": { "id": "sr_...", "status": "COMPLETED", "completedAt": "2026-12-25T15:30:00Z" } }`
