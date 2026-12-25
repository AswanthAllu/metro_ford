# Specification: 005 — Technician Lifecycle & Task Execution

**Backlog Reference:** `backlog/B-05-technician-task-lifecycle/item.md`
**Architecture Pillar:** 4. Technician Lifecycle (`Assigned -> In Progress -> Pending Approval -> Closed; If Rejected, Return to In Progress`)

## 1. Overview
Defines technician skill-based assignment and the 4-state task lifecycle (`ASSIGNED` -> `IN_PROGRESS` -> `PENDING_APPROVAL` -> `CLOSED`), including manager rejection back to `IN_PROGRESS`.

## 2. Functional Requirements
- **FR-01 Skill-Based Assignment:** Recommend an `active` technician whose `skillCategories` include the task's `categoryId` (or `general_service`) with the fewest active (`ASSIGNED` / `IN_PROGRESS` / `PENDING_APPROVAL`) tasks. Allow Service Manager override.
- **FR-02 Task Execution States:**
  - `ASSIGNED` -> `IN_PROGRESS` (Technician starts work)
  - `IN_PROGRESS` -> `PENDING_APPROVAL` (Technician submits work notes and parts usage for review)
  - `PENDING_APPROVAL` -> `CLOSED` (Service Manager approves)
  - `PENDING_APPROVAL` -> `IN_PROGRESS` (Service Manager rejects with reason)
- **FR-03 Submission Validation:** Prevent transition to `PENDING_APPROVAL` if work notes are empty or required parts usage has not been logged.

## 3. Acceptance Criteria
- Inactive technicians or technicians without matching `skillCategories` are never auto-assigned.
- Submitting a task sets status to `PENDING_APPROVAL` rather than immediately closing the service.
- Rejecting a task returns it to `IN_PROGRESS` with manager feedback visible to the technician.
