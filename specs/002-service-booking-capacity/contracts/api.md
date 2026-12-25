# API Contracts: 002 — Service Booking & Daily Capacity Management

## `GET /api/bookings/availability?startDate=2026-12-25&days=3`
Response (`200 OK`):
```json
{
  "data": [
    {
      "date": "2026-12-25",
      "generalCapacity": 20,
      "generalReserved": 14,
      "generalRemaining": 6,
      "repairCapacity": 5,
      "repairReserved": 5,
      "repairRemaining": 0
    }
  ]
}
```

## `POST /api/bookings`
Request:
```json
{
  "customerId": "cust_1",
  "vehicleId": "veh_1",
  "serviceType": "REPAIR",
  "startDate": "2026-12-25",
  "durationDays": 2,
  "requestedServiceSummary": "Brake vibration at highway speed",
  "source": "STAFF"
}
```
Response (`201 Created`): `{ "data": { "id": "bk_...", "bookingNumber": "BK-20261225-004", "status": "CONFIRMED" } }`
Error (`409 Conflict`): `{ "error": "Repair capacity full on 2026-12-25.", "suggestedStartDate": "2026-12-26" }`
