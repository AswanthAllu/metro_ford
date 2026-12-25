# API Contracts: 001 — Customer & Vehicle Management

## `POST /api/customers`
Request:
```json
{
  "fullName": "Aarav Sharma",
  "phone": "+91 98765 43210",
  "email": "aarav@example.com",
  "address": "12 MG Road, Bengaluru"
}
```
Response (`201 Created`): `{ "data": { "id": "cust_...", "fullName": "...", "phone": "...", "createdAt": "..." } }`
Error (`409 Conflict`): `{ "error": "Customer with this phone number already exists." }`

## `POST /api/vehicles`
Request:
```json
{
  "customerId": "cust_1",
  "modelId": "model_ecosport",
  "registrationNumber": "KA01AB1234",
  "vin": "MAJAXXMRKA1234567",
  "year": 2022,
  "color": "Moon Dust Silver",
  "odometerKm": 24500
}
```
Response (`201 Created`): `{ "data": { "id": "veh_...", ... } }`

## `GET /api/vehicles/{id}/service-history`
Response (`200 OK`): `{ "data": { "vehicle": {...}, "bookings": [...], "serviceRecords": [...], "warranties": [...] } }`
