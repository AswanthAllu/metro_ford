# Feature Specification: Customer Registration and Authentication

**Feature Branch**: `branch_wave_1`
**Created**: 2026-12-25
**Status**: Draft
**Backlog Items**: `P0-04`, `P0-05`

## User Scenarios & Testing

### User Story 1 - Customer Registration (Priority: P1)
As a customer, I want to register with my name, optional email, and password so that I can create an account securely.

**Acceptance Scenarios**:
1. **Given** valid name, email, and strong password, **When** `POST /api/auth/register` is called, **Then** a customer is created in `customers` with an Argon2id `password_hash` and `201 Created` is returned without `password_hash`.
2. **Given** an already registered email, **When** `POST /api/auth/register` is called, **Then** `409 Conflict` is returned.
3. **Given** a weak or short password (< 8 chars or missing complexity), **When** `POST /api/auth/register` is called, **Then** `422 Unprocessable Entity` is returned.
4. **Given** no email is provided, **When** `POST /api/auth/register` is called, **Then** the customer is created with `email = NULL`.

### User Story 2 - Customer Login & JWT Issuance (Priority: P1)
As a registered customer, I want to log in with my email and password so that I receive a JWT access token with `CUSTOMER` role.

**Acceptance Scenarios**:
1. **Given** valid email and password, **When** `POST /api/auth/login` is called, **Then** `200 OK` is returned with a JWT access token containing `sub` (customer UUID) and `role: "CUSTOMER"`.
2. **Given** an unknown email or wrong password, **When** `POST /api/auth/login` is called, **Then** `401 Unauthorized` is returned with the same generic error message.
3. **Given** a customer's `password_hash` needs rehashing, **When** they log in successfully, **Then** the hash is rehashed and persisted.
4. **Given** repeated failed/excessive login attempts, **When** the rate limit is exceeded, **Then** `429 Too Many Requests` is returned.

### User Story 3 - Customer Profile & Ownership Access (Priority: P2)
As an authenticated customer, I want to view and update my own profile and be blocked from accessing other customers' data.

**Acceptance Scenarios**:
1. **Given** a valid `CUSTOMER` JWT, **When** `GET /api/customers/me` or `PATCH /api/customers/me` is called, **Then** the authenticated customer's profile is returned/updated without `password_hash`.
2. **Given** an invalid, expired, or missing JWT, **When** a protected endpoint is called, **Then** `401 Unauthorized` is returned.
