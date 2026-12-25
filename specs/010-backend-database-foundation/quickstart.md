# Quickstart: Backend and Database Model Foundation

Follow [backend setup](../../backend/README.md) to create an environment, install dependencies, configure the database URL, and start the service.

1. Run the tests documented in the backend README.
2. With a reachable PostgreSQL database configured, request `GET /api/health` and compare the result with the [health contract](contracts/health.md).
3. With the database unavailable, confirm the endpoint returns 503 without connection details.

The model tests inspect PostgreSQL DDL but do not apply it. Database creation, migrations, and live constraint tests are outside the current increment.
