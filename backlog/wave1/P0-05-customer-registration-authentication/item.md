# P0-05: Customer registration and authentication

- **Phase:** Phase 0 - Project foundation and database setup
- **Owner:** Dev 1
- **Dependencies:** P0-01, P0-02, P0-03

## User Story
As a customer, I want to register and log in securely so I can access my account and vehicles.

## Acceptance Criteria
1. Inspect and reuse the existing FastAPI architecture, PostgreSQL models and migrations, JWT utilities, and API response and error formats before implementation. If JWT support is not yet available, complete that prerequisite before integrating login.
2. Use only `customers` for customer profile and authentication: `id` UUID primary key, `name` VARCHAR(150) NOT NULL, `email` VARCHAR(255) UNIQUE and nullable, and `password_hash` VARCHAR(255) NOT NULL. Do not create a separate authentication table or salt column.
3. Use `argon2-cffi` with Argon2id, added with `uv add argon2-cffi`. Provide reusable `hash_password()`, `verify_password()`, and `check_needs_rehash()` methods. Each hash uses a random salt and stores the complete encoded hash in `password_hash`; never persist plaintext passwords.
4. `POST /api/auth/register` validates name, optional email, and password strength and length; rejects duplicate supplied emails; hashes the password; and creates the customer. Enforce email uniqueness in PostgreSQL, including concurrent registrations. Registration without email is allowed, but email-based login requires an email.
5. `POST /api/auth/login` accepts email and password, looks up the customer by email, verifies the stored hash, and returns an access token using the existing JWT implementation. Rehash and persist the password after successful verification when the configured parameters require it.
6. Reject incorrect passwords and unregistered emails with the same generic invalid-credentials response. Never return password hashes or log passwords, including on errors.
7. Rate-limit login attempts, enforce HTTPS in production, and load JWT secrets from environment variables. Document the password policy and rate-limit configuration.
8. Provide migrations for the customer schema. If existing customer records lack password hashes, handle them through an explicit secure credential-enrollment or reset process before enforcing NOT NULL; do not use a shared or plaintext default password.
9. Test successful registration, duplicate email rejection, random salts and password verification, successful login, incorrect passwords, unknown emails, hash-free API responses, and integration with existing JWT authentication.
10. Test optional email registration, password validation, rate limiting, rehash-on-login, and concurrent duplicate-email registration. Verify the migration and that no separate customer authentication table or salt column is created.
11. Issue customer access tokens with the authenticated customer ID as subject and a server-assigned `CUSTOMER` role claim using the shared JWT implementation. Registration and login requests cannot select or change their role.
12. Enforce RBAC on protected APIs using validated JWT claims and continue to restrict customer data to its owner. Reject invalid or expired tokens and deny customer access to administrator-only endpoints.
13. Test the customer role claim, customer access to their own resources, denial of access to another customer's resources and administrator-only endpoints, and rejection of forged or expired tokens.

## Request Examples

`POST /api/auth/register`

```json
{
  "name": "Rahul Sharma",
  "email": "rahul@gmail.com",
  "password": "MyStrongPassword123"
}
```

`POST /api/auth/login`

```json
{
  "email": "rahul@gmail.com",
  "password": "MyStrongPassword123"
}
```