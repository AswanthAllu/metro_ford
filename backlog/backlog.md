# Dealer Service Booking Management System — MVP Development Backlog

**Document Version:** 1.0 | **Date:** 24 December 2026
**Scope:** Simplified System Requirements, Development Backlog & Acceptance Criteria

## Key Architectural Decisions
1. **One staff identity table (`users`):** Technicians are staff users with `role = 'TECHNICIAN'` and `skills` (no separate `technicians` table).
2. **One task model (`service_tasks`):** Both general-service checklist items and repair activities use `service_tasks`.
3. **One central service record (`service_orders`):** Represents the entire vehicle visit from check-in to completion.
4. **One chat message table (`chat_messages`):** User and AI messages are stored with their sender type; `agent_name` is nullable and identifies the agent when recorded.
5. **Human-controlled approvals:** AI recommends; Service Manager and Customer approve; Backend enforces all rules.

---

## Ticket Progress Summary
- **Status Legend:** `TODO` | `IN_PROGRESS` | `COMPLETED`
- **Total Tickets:** 51 (`TODO`: 51 | `IN_PROGRESS`: 0 | `COMPLETED`: 0)

---

## Setup and Role-Based Waves

Each ticket is stored once. Wave0 contains the selected setup work; waves 1–5 organize workflow/backend work by primary user role, and wave6 describes frontend portal experiences and their integration with those workflows. Wave numbers are not a delivery sequence, permission boundary, or guarantee of independence. Follow the ticket dependencies in the index, including dependencies across waves. Three developers can work on ready tickets in parallel; the index retains the existing accountable owners.

| Wave | Primary role | Contents |
|---|---|---|
| [wave0](wave0/) | Shared setup | Database design and setup (`P0-01`) |
| [wave1](wave1/) | Customer | Registration, vehicles, booking, estimates, approvals, history, notifications, and shared assistant/chat |
| [wave2](wave2/) | Service Desk | Vehicle check-in and general-service checklist |
| [wave3](wave3/) | Technician | Inspections, execution, repair discovery, parts consumption, and repair analysis |
| [wave4](wave4/) | Service Manager | Assignments, reviews, approvals, repair planning, dashboard, scheduling, and shared foundation/release work |
| [wave5](wave5/) | Inventory Manager | Parts catalogue and stock availability |
| [wave6](wave6/) | Frontend | Authentication, role-aware portal screens, workflow interactions, and frontend/backend integration |

The remaining backend setup, staff access, and deployment tickets are grouped in wave4 for organization only; they support all roles and do not imply Service Manager permissions. Assistant/chat tickets in wave1 also support staff. Wave6 records frontend scope for the existing portal and does not replace the backend workflow tickets or their acceptance criteria. Role groups are deliberately unequal in size.

Start with shared prerequisites such as `P0-01` and `P0-02`; prepare contracts, tests, and isolated prototypes for later tickets in parallel where useful. Preparation does not complete a ticket or remove its integration dependencies. Begin any ticket when its own prerequisites are ready rather than waiting for an entire role group.

`P4-03` and `P4-05` are a coupled assignment in wave4: although the index lists `P4-03` as a prerequisite of `P4-05`, task creation and reservation are required in one transaction. Implement and accept them together. Their unavailable-parts behavior must be clarified before acceptance: `P4-03` requires both a `WAITING_FOR_PARTS` task and no task without a reservation.

---

## Dependency Overview (Critical Path)

```mermaid
flowchart LR
  P0["Phase 0: DB, FastAPI, Auth"] --> P1["Phase 1: Customer, Vehicle, Booking, Check-in"]
  P1 --> P2["Phase 2: General Servicing & Tasks"]
  P1 --> P3["Phase 3: Inspection, AI Analysis & Approvals"]
  P3 --> P4["Phase 4: Inventory Reservation & Repair Execution"]
  P2 --> P5["Phase 5: Manager Dashboard & Final Completion"]
  P4 --> P5
  P0 --> P6["Phase 6: AI Chat History & Workforce Scheduling"]
  P3 --> P6
  P4 --> P6
  P5 --> P7["Phase 7: Docker, GitLab CI/CD, Terraform & GCP"]
  P6 --> P7
```

---

## Backlog Index (Phases 0–7)

### Frontend Wave 6 – Portal Experience and Workflow Integration
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| F6-01 | [wave6/F6-01-authentication-and-permissions](wave6/F6-01-authentication-and-permissions/item.md) | Authentication and permission-aware navigation | `TODO` | `P0-03`, `P0-04`, `P0-05` | Frontend team |
| F6-02 | [wave6/F6-02-role-aware-dashboard](wave6/F6-02-role-aware-dashboard/item.md) | Role-aware operational dashboard | `TODO` | `P1-02`, `P2-04`, `P4-02`, `P5-01` | Frontend team |
| F6-03 | [wave6/F6-03-booking-and-check-in-experience](wave6/F6-03-booking-and-check-in-experience/item.md) | Booking and vehicle check-in experience | `TODO` | `P1-02`, `P1-03`, `P1-04`, `P1-05` | Frontend team |
| F6-04 | [wave6/F6-04-customer-and-vehicle-experience](wave6/F6-04-customer-and-vehicle-experience/item.md) | Customer and vehicle management experience | `TODO` | `P0-04`, `P1-01` | Frontend team |
| F6-05 | [wave6/F6-05-workshop-and-repair-experience](wave6/F6-05-workshop-and-repair-experience/item.md) | Workshop, inspection, and repair experience | `TODO` | `P2-01`, `P2-02`, `P2-03`, `P2-04`, `P3-01`, `P3-03`, `P4-07`, `P5-02` | Frontend team |
| F6-06 | [wave6/F6-06-inventory-experience](wave6/F6-06-inventory-experience/item.md) | Parts and inventory experience | `TODO` | `P4-01`, `P4-02` | Frontend team |
| F6-07 | [wave6/F6-07-assistant-and-chat-experience](wave6/F6-07-assistant-and-chat-experience/item.md) | Assistant and chat experience | `TODO` | `P6-01`, `P6-02`, `P6-03` | Frontend team |
| F6-08 | [wave6/F6-08-administration-experience](wave6/F6-08-administration-experience/item.md) | Administration and access-management experience | `TODO` | `P0-03`, `P0-06` | Frontend team |

### Phase 0 – Project Foundation and Database Setup
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P0-01 | [wave0/P0-01-database-design-setup](wave0/P0-01-database-design-setup/item.md) | Database design and setup | `TODO` | None | All / Dev 1 |
| P0-02 | [wave4/P0-02-backend-application-setup](wave4/P0-02-backend-application-setup/item.md) | Backend application setup (FastAPI) | `TODO` | `P0-01` | Dev 1 |
| P0-03 | [wave4/P0-03-staff-auth-rbac](wave4/P0-03-staff-auth-rbac/item.md) | Staff authentication and role-based access | `TODO` | `P0-01`, `P0-02` | Dev 1 |
| P0-04 | [wave1/P0-04-customer-registration-access](wave1/P0-04-customer-registration-access/item.md) | Customer registration and access | `TODO` | `P0-01`, `P0-02`, `P0-05` | Dev 1 |
| P0-05 | [wave1/P0-05-customer-registration-authentication](wave1/P0-05-customer-registration-authentication/item.md) | Customer registration and authentication | `TODO` | `P0-01`, `P0-02`, `P0-03` | Dev 1 |
| P0-06 | [wave4/P0-06-admin-staff-management](wave4/P0-06-admin-staff-management/item.md) | Admin and staff management | `TODO` | `P0-01`, `P0-02`, `P0-03`, `P0-05` | Dev 1 |

### Phase 1 – Customer, Vehicle and Booking Management
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P1-01 | [wave1/P1-01-customer-vehicle-management](wave1/P1-01-customer-vehicle-management/item.md) | Customer and vehicle management | `TODO` | `P0-03`, `P0-04` | Dev 1 |
| P1-02 | [wave1/P1-02-service-booking](wave1/P1-02-service-booking/item.md) | Service booking | `TODO` | `P1-01` | Dev 1 |
| P1-03 | [wave1/P1-03-daily-booking-capacity](wave1/P1-03-daily-booking-capacity/item.md) | Daily booking capacity (20 GS / 5 Repair) | `TODO` | `P1-02` | Dev 1 |
| P1-04 | [wave1/P1-04-booking-cancellation-rescheduling](wave1/P1-04-booking-cancellation-rescheduling/item.md) | Booking cancellation and rescheduling | `TODO` | `P1-02`, `P1-03` | Dev 1 |
| P1-05 | [wave2/P1-05-vehicle-checkin-service-order](wave2/P1-05-vehicle-checkin-service-order/item.md) | Vehicle check-in and service order creation | `TODO` | `P1-02`, `P0-03` | Dev 1 |

### Phase 2 – General Servicing and Technician Management
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P2-01 | [wave2/P2-01-general-service-checklist](wave2/P2-01-general-service-checklist/item.md) | General-service checklist | `TODO` | `P1-05` | Dev 2 |
| P2-02 | [wave4/P2-02-technician-assignment](wave4/P2-02-technician-assignment/item.md) | Technician assignment | `TODO` | `P0-03`, `P2-01` | Dev 2 |
| P2-03 | [wave3/P2-03-technician-task-execution](wave3/P2-03-technician-task-execution/item.md) | Technician task execution | `TODO` | `P2-02` | Dev 2 |
| P2-04 | [wave4/P2-04-manager-task-approval](wave4/P2-04-manager-task-approval/item.md) | Manager task approval | `TODO` | `P2-03` | Dev 2 |
| P2-05 | [wave4/P2-05-general-service-completion](wave4/P2-05-general-service-completion/item.md) | General-service completion | `TODO` | `P2-04` | Dev 2 |
| P2-06 | [wave3/P2-06-additional-repair-discovery](wave3/P2-06-additional-repair-discovery/item.md) | Additional repair discovery | `TODO` | `P2-03`, `P3-03` | Dev 2 |

### Phase 3 – Repair Inspection, AI Analysis and Customer Approval
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P3-01 | [wave3/P3-01-technician-inspection](wave3/P3-01-technician-inspection/item.md) | Technician inspection | `TODO` | `P1-05`, `P0-03` | Dev 2 |
| P3-02 | [wave3/P3-02-ai-repair-recommendations](wave3/P3-02-ai-repair-recommendations/item.md) | AI repair recommendations (`REPAIR_ANALYSIS_AGENT`) | `TODO` | `P3-01`, `P4-01` | Dev 3 |
| P3-03 | [wave4/P3-03-manager-proposal-review](wave4/P3-03-manager-proposal-review/item.md) | Service Manager proposal review | `TODO` | `P3-01`, `P3-02` | Dev 2 |
| P3-04 | [wave1/P3-04-repair-estimate-calculation](wave1/P3-04-repair-estimate-calculation/item.md) | Repair estimate calculation | `TODO` | `P3-03`, `P4-01` | Dev 2 |
| P3-05 | [wave1/P3-05-customer-repair-approval](wave1/P3-05-customer-repair-approval/item.md) | Customer repair approval | `TODO` | `P3-04`, `P0-04` | Dev 2 |
| P3-06 | [wave4/P3-06-revised-repair-proposal](wave4/P3-06-revised-repair-proposal/item.md) | Revised repair proposal | `TODO` | `P3-05`, `P2-06` | Dev 2 |

### Phase 4 – Inventory Management and Repair Execution
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P4-01 | [wave5/P4-01-parts-catalogue](wave5/P4-01-parts-catalogue/item.md) | Parts catalogue | `TODO` | `P0-01`, `P0-03` | Dev 2 |
| P4-02 | [wave5/P4-02-inventory-availability](wave5/P4-02-inventory-availability/item.md) | Inventory availability (`Available = OnHand - Reserved`) | `TODO` | `P4-01` | Dev 2 |
| P4-03 | [wave4/P4-03-reserve-parts](wave4/P4-03-reserve-parts/item.md) | Reserve parts | `TODO` | `P4-02`, `P3-05` | Dev 2 |
| P4-04 | [wave3/P4-04-record-parts-consumption](wave3/P4-04-record-parts-consumption/item.md) | Record actual parts consumption | `TODO` | `P4-03`, `P4-07` | Dev 2 |
| P4-05 | [wave4/P4-05-create-repair-tasks](wave4/P4-05-create-repair-tasks/item.md) | Create repair tasks | `TODO` | `P3-05`, `P4-03` | Dev 2 |
| P4-06 | [wave4/P4-06-skilled-technician-assignment](wave4/P4-06-skilled-technician-assignment/item.md) | Skilled technician assignment | `TODO` | `P4-05`, `P2-02` | Dev 2 |
| P4-07 | [wave3/P4-07-repair-execution-task-approval](wave3/P4-07-repair-execution-task-approval/item.md) | Repair execution and task approval | `TODO` | `P4-06`, `P2-04` | Dev 2 |

### Phase 5 – Manager Dashboard and Final Service Completion
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P5-01 | [wave4/P5-01-service-manager-dashboard](wave4/P5-01-service-manager-dashboard/item.md) | Service Manager dashboard | `TODO` | `P1-05`, `P2-04`, `P3-05`, `P4-07` | Dev 3 |
| P5-02 | [wave4/P5-02-final-quality-approval](wave4/P5-02-final-quality-approval/item.md) | Final quality approval | `TODO` | `P2-05`, `P4-07`, `P4-04` | Dev 2 / Dev 3 |
| P5-03 | [wave1/P5-03-customer-service-history](wave1/P5-03-customer-service-history/item.md) | Customer service history | `TODO` | `P5-02`, `P0-04` | Dev 1 |
| P5-04 | [wave1/P5-04-customer-notifications](wave1/P5-04-customer-notifications/item.md) | Customer notifications | `TODO` | `P1-02`, `P3-04`, `P5-02` | Dev 3 |

### Phase 6 – AI Assistant, Chat History and Workforce Scheduling
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P6-01 | [wave1/P6-01-ai-assistant](wave1/P6-01-ai-assistant/item.md) | AI assistant | `TODO` | `P1-03`, `P3-02`, `P4-02`, `P6-02` | Dev 3 |
| P6-02 | [wave1/P6-02-persist-chat-messages](wave1/P6-02-persist-chat-messages/item.md) | Persist all chat messages (with `agent_name`) | `TODO` | `P0-01`, `P0-02` | Dev 3 |
| P6-03 | [wave1/P6-03-retrieve-conversation-history](wave1/P6-03-retrieve-conversation-history/item.md) | Retrieve conversation history | `TODO` | `P6-02`, `P0-03`, `P0-04` | Dev 3 |
| P6-04 | [wave4/P6-04-technician-scheduling-suggestions](wave4/P6-04-technician-scheduling-suggestions/item.md) | Generate technician scheduling suggestions | `TODO` | `P4-06`, `P5-01` | Dev 3 |
| P6-05 | [wave4/P6-05-periodic-workforce-replanning](wave4/P6-05-periodic-workforce-replanning/item.md) | Periodic workforce re-planning (Cron) | `TODO` | `P6-04` | Dev 3 |

### Phase 7 – Deployment and Release
| ID | Folder | Title | Status | Depends On | Owner |
|---|---|---|---|---|---|
| P7-01 | [wave4/P7-01-docker-containerization](wave4/P7-01-docker-containerization/item.md) | Docker containerization | `TODO` | `P0-02` | Dev 3 |
| P7-02 | [wave4/P7-02-gitlab-cicd](wave4/P7-02-gitlab-cicd/item.md) | GitLab CI/CD | `TODO` | `P7-01` | Dev 3 |
| P7-03 | [wave4/P7-03-terraform-infrastructure](wave4/P7-03-terraform-infrastructure/item.md) | Terraform infrastructure | `TODO` | `P7-01` | Dev 3 |
| P7-04 | [wave4/P7-04-deployment-and-monitoring](wave4/P7-04-deployment-and-monitoring/item.md) | Deployment and monitoring (GCP) | `TODO` | `P7-02`, `P7-03`, `P5-02`, `P6-05` | Dev 3 |

---

## Definition of Done (All Backlog Items)
1. API validation is implemented.
2. Authentication and authorization are implemented where required.
3. Business rules are enforced in the backend.
4. Database changes are covered by migrations.
5. Success and failure cases are tested.
6. Important mutations record the actor and timestamp.
7. No unauthorized data access is possible.
8. API documentation (Swagger/OpenAPI) is updated.
9. Frontend integration works where applicable.
10. Data is persisted in PostgreSQL.
11. No secrets or passwords are exposed in logs.
