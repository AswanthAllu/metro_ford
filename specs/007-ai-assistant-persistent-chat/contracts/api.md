# API Contracts: 007 — AI Assistant & Persistent Chat

## `POST /api/chat/sessions/{id}/messages`
Request:
```json
{
  "content": "Need a brake repair booking for Aarav's EcoSport tomorrow",
  "context": { "activeServiceRecordId": null }
}
```
Response (`200 OK`):
```json
{
  "data": {
    "userMessage": { "id": "msg_1", "role": "user", "content": "..." },
    "assistantMessage": {
      "id": "msg_2",
      "role": "assistant",
      "content": "Repair capacity is available tomorrow. Please confirm the booking proposal below.",
      "proposedAction": {
        "id": "act_1",
        "type": "PROPOSE_BOOKING",
        "status": "PROPOSED",
        "payload": { "customerId": "cust_1", "vehicleId": "veh_1", "serviceType": "REPAIR", "startDate": "2026-12-25", "durationDays": 1 }
      }
    }
  }
}
```
