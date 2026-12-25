# API Contracts: 006 — Inventory & Parts Management

## `POST /api/tasks/{id}/parts`
Request:
```json
{
  "partId": "part_oil_filter",
  "actionType": "REPLACED",
  "quantity": 1
}
```
Response (`201 Created`): `{ "data": { "usage": {...}, "remainingStock": 18, "movementId": "mov_..." } }`
Error (`409 Conflict`): `{ "error": "Insufficient stock for part_oil_filter." }`

## `PATCH /api/inventory/parts/{id}/stock`
Request: `{ "movementType": "RECEIPT", "delta": 20, "reason": "Weekly Ford OEM restock" }`
Response (`200 OK`): `{ "data": { "partId": "...", "quantityAvailable": 38, "movementId": "mov_..." } }`
