# P0-06: Admin and staff management

- **Phase:** Phase 0 - Project foundation and database setup
- **Owner:** Dev 1
- **Dependencies:** P0-01, P0-02, P0-03, P0-05

## User Story
As an Admin, I want to manage staff accounts securely so only authorized, active staff can access their assigned functionality.

## Implementation Prerequisites
1. Inspect and reuse the database models, migrations, JWT implementation, password service, route-service-repository architecture, and API response conventions established by the prerequisite tickets.
2. The current workspace has no Python backend, JWT implementation, or login page. Complete the prerequisite foundation and shared authentication before integrating this item; establish a secure initial Admin provisioning process without public staff registration.
3. This request supports `ADMIN`, `MANAGER`, and `TECHNICIAN`, while P0-03 also names Service Desk and Inventory Manager roles. Resolve the role mapping and migration of any existing users before enforcing an exclusive role list; do not silently remove existing permissions.

## Acceptance Criteria
1. Customers register themselves through customer registration; staff accounts are created and managed only by an authorized Admin. There is no public staff registration.
2. Reuse the `users` table: UUID primary key `id`; required `name` VARCHAR(150), unique required `email` VARCHAR(255), `password_hash` TEXT and `role` VARCHAR(30); nullable `skills` JSONB; and `is_active` BOOLEAN NOT NULL DEFAULT TRUE. Provide a migration and do not create a separate staff authentication or salt table.
3. Reuse the shared `argon2-cffi` Argon2id password service for customers and staff. Generate a random salt for each password and store its complete encoded hash; never store or return plaintext passwords, expose password hashes, or log passwords.
4. `POST /api/auth/staff/login` accepts email and password, verifies the staff account and password, rejects inactive accounts, and returns a JWT containing the staff ID as subject, account type and server-assigned role. Use generic errors for invalid credentials and rate-limit login.
5. Only an authenticated, authorized Admin can access any staff management endpoint below. Enforce authorization in FastAPI, not solely through frontend restrictions. Managers and technicians cannot access these endpoints; any future manager read access requires a separately approved permission change.
6. `POST /api/staff` validates name, email, password, supported role and optional skills; rejects duplicate email, including concurrent requests; hashes the password; and returns created staff details without the hash. Use a transaction and enforce uniqueness in PostgreSQL.
7. `GET /api/staff` lists staff names, emails, roles, skills and account status. `GET /api/staff/{id}` returns an individual staff member's details without password information.
8. `PUT /api/staff/{id}` updates name, email and skills only; ordinary profile updates cannot change roles, passwords or password hashes. Validate input and reject duplicate emails.
9. `PATCH /api/staff/{id}/role` validates the requested role and records the actor, timestamp, old role and new role. Role changes take effect on subsequent authorization checks even for previously issued tokens.
10. `PATCH /api/staff/{id}/status` activates or deactivates staff. Inactive staff cannot log in, and existing sessions are rejected on subsequent authorization checks. Keep staff records for historical bookings and service records.
11. Prevent role changes or deactivation from removing the last active Admin, including concurrent requests; enforce this transactionally and test concurrent attempts.
12. Use one React application and one login page with Customer and Staff options. Staff login uses `POST /api/auth/staff/login`; after authentication, route `ADMIN`, `MANAGER` and `TECHNICIAN` to their respective dashboards based on the verified role.
13. The Admin Dashboard provides staff listing, details, creation, editing, role management and activation/deactivation. Never display password hashes.
14. Document the endpoints and authentication in OpenAPI. Deliver database model updates and migration, backend APIs and authorization, shared password and JWT integration, frontend integration, and automated API and service tests.
15. Test Admin login; all supported staff roles; denied non-Admin and unauthenticated access; password hashing and absence of password hashes in responses; duplicate emails; profile updates; role changes; deactivation and reactivation; blocked inactive login; immediate enforcement for existing tokens; and last-active-Admin protection.
16. Generate a unique, immutable human-readable staff display code, such as `EMP-000001`, for each staff account. Return and show it in staff lists and details; it is for display, not authentication or authorization.
17. Persist the code in `users.display_code` with database-enforced uniqueness, backfill existing staff during migration, and safely generate distinct codes for concurrent creations. Continue using the UUID `id` for API paths, JWT subjects and database relationships.
18. Test code generation, uniqueness under concurrent creation, migration backfill, and stability across staff updates, role changes and activation or deactivation.