# API Contracts: 004 — Repair Servicing Workflow & Repair Assistant Agent

## `POST /api/services/{id}/inspections`
Request:
```json
{
  "customerReportedProblem": "Grinding noise and vibration when braking at highway speed",
  "observedSymptoms": ["Front-end steering shudder above 70 km/h", "Metallic squeal on light braking"],
  "physicalInspectionFindings": "Front brake pads worn to 1.8mm; light scoring on FL/FR rotors",
  "occurrenceConditions": "Occurs during moderate-to-hard braking above 60 km/h",
  "diagnosticTestObservations": "Road test confirmed pulsation; ABS scan shows no fault codes",
  "attachments": ["https://storage.example.com/inspections/sr_101_fl_pad.jpg"],
  "categoryId": "brakes"
}
```
Response (`201 Created`): `{ "data": { "inspection": { "id": "insp_...", "serviceOrderId": "sr_101" } } }`

## `POST /api/services/{id}/ai-repair-analysis` (`REPAIR_ANALYSIS_AGENT`)
Response (`200 OK`):
```json
{
  "data": {
    "agentName": "REPAIR_ANALYSIS_AGENT",
    "confirmedObservations": ["Front brake pads worn below 2mm limit (1.8mm)", "Rotor surface scoring on FL/FR"],
    "suspectedFaults": ["Possible rotor runout causing steering wheel shudder"],
    "possibleCauses": ["Normal pad wear", "Heat-warped front brake rotors"],
    "missingDiagnosticInfo": ["Exact rotor thickness measurement vs. minimum spec"],
    "recommendedFurtherChecks": ["Measure FL/FR rotor thickness with micrometer", "Check caliper slide pin movement"],
    "proposedRepairActions": [
      {
        "description": "Replace front brake pads and resurface/replace front rotors",
        "requiredSkills": ["BRAKES"],
        "suggestedPartIds": ["part_brake_pad_front", "part_brake_rotor_front"],
        "estimatedDurationHours": 2.0
      }
    ],
    "estimatedCost": {
      "partsTotal": 6400,
      "labourTotal": 1800,
      "estimatedTotal": 8200,
      "pricingSource": "BACKEND_CATALOGUE"
    },
    "proposalStatus": "MANAGER_REVIEW"
  }
}
```

## `POST /api/services/{id}/repair-plan/review`
Request: `{ "decision": "APPROVED", "notes": "Approved for customer estimate." }`
Response (`200 OK`): `{ "data": { "proposalId": "prop_...", "managerStatus": "APPROVED", "customerStatus": "PENDING" } }`
