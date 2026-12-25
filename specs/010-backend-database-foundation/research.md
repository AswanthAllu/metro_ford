# Research: Backend and Database Model Foundation

## Database design

- **Decision**: Use the 15 tables and constraints specified in P0-01 as the source of truth.
- **Rationale**: The backlog provides the detailed schema and the user requested models only.
- **Alternative**: Create migrations and tables now; deferred by the user.

## Display codes

- **Decision**: Use separate PostgreSQL sequences and server defaults for staff and task codes.
- **Rationale**: Sequence-generated values are stable and distinct across concurrent inserts; uniqueness is enforced by the model's database constraint.
- **Alternative**: Application-side counters; these require additional coordination between writers.

## Validation

- **Decision**: Use mocked readiness tests and compile PostgreSQL DDL without connecting to a shared database.
- **Rationale**: The increment does not deploy a schema, and no isolated test database has been configured.
- **Alternative**: Live constraint tests; defer until an isolated PostgreSQL test database is available.
