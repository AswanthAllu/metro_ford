# API Contracts: 008 — Cron Job – Workforce Re-planning

## `POST /api/internal/cron/workforce-replan`
Response (`200 OK`):
```json
{
  "data": {
    "proposalId": "prop_20261225_01",
    "status": "PENDING_REVIEW",
    "changesCount": 2,
    "proposedChanges": [
      { "taskId": "task_12", "categoryId": "brakes", "fromTechnicianId": "tech_2", "toTechnicianId": "tech_5", "reason": "Balances active workload from 4 to 2 tasks" }
    ]
  }
}
```

## `POST /api/workforce/proposals/{id}/review`
Request: `{ "decision": "APPROVED", "notes": "Balances afternoon bay load." }`
Response (`200 OK`): `{ "data": { "proposalId": "prop_20261225_01", "status": "APPROVED", "updatedTaskIds": ["task_12"] } }`
