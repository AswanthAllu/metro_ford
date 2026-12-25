# Feature Specification: Backend and Database Model Foundation

**Feature Branch**: Current branch

**Created**: 2026-12-25

**Status**: In progress

**Input**: Set up the backend first and define the database as SQLAlchemy models only.

## User Scenarios & Testing

### User Story 1 - Start the backend (Priority: P1)

As a developer, I can configure and start the backend, inspect its API documentation, and check its database readiness.

**Independent Test**: Start the application with configuration and request its documentation and health endpoint.

**Acceptance Scenarios**:

1. **Given** a working database connection, **When** the health endpoint is requested, **Then** it reports the service and database as ready.
2. **Given** a database connection failure, **When** readiness is requested, **Then** it reports an unavailable service without exposing connection details.

### User Story 2 - Share the data model (Priority: P2)

As a developer, I can use a common model for customers, vehicles, staff, bookings, work, inventory, approvals, and conversations.

**Independent Test**: Inspect the model metadata and generated PostgreSQL definitions without changing a database.

**Acceptance Scenarios**:

1. **Given** the P0-01 table definitions, **When** the model metadata is inspected, **Then** all 15 core tables, fields, and relationships are represented.
2. **Given** an invalid owner, actor, approval target, duplicate key, or foreign key, **When** the schema is later created, **Then** its database constraints reject the record.

### Edge Cases

- Missing or invalid database configuration must fail explicitly.
- Nullable unique values may be absent more than once.
- A booking may have no service order; an order may have multiple inspections.
- The database is not created or modified by importing models or starting the backend.

## Requirements

### Functional Requirements

- **FR-001**: Provide a configurable backend, a health endpoint, and interactive API documentation.
- **FR-002**: Report database connectivity failures without revealing connection secrets.
- **FR-003**: Represent the 15 core entities and the columns, foreign keys, uniqueness, and check constraints in P0-01.
- **FR-004**: Generate stable unique display codes for staff and service tasks.
- **FR-005**: Reject ambiguous chat owners, approval actors, and approval targets through database constraints.
- **FR-006**: Do not add migrations or create tables automatically in this increment.
- **FR-007**: Remove the separate `stock_transactions` and `service_history` table requirements; retain the business requirement to record stock movements.

### Key Entities

The P0-01 ticket defines the authoritative fields and relationships for customers, vehicle models, vehicles, users, service types, bookings, service orders, inspections, repair proposals, service tasks, parts, inventory stock, approvals, chat sessions, and chat messages.

## Success Criteria

### Measurable Outcomes

- **SC-001**: All 15 specified core entities are represented with their required fields and constraints.
- **SC-002**: Backend readiness distinguishes successful and failed database checks without leaking configuration.
- **SC-003**: Automated checks cover valid and invalid configuration, health behavior, and model schema definitions.

## Assumptions

- This is a new database; existing-data backfills are outside this increment.
- Authentication, feature APIs, actual schema creation, migrations, and production deployment are separate work.
- The project constitution is still an unfilled template and imposes no ratified project-specific gates.
