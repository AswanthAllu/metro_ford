# P0-03: Staff authentication and role-based access

- **Phase:** Phase 0 – Project foundation and database setup
- **Owner:** Dev 1

## User Story
As a dealership employee, I want to authenticate so I can access only the functionality permitted for my role.

## Acceptance Criteria
1. Staff users can log in.
2. Passwords are securely hashed.
3. Invalid credentials are rejected.
4. Protected APIs require authentication.
5. Service Desk, Technician, Inventory Manager and Service Manager have different permissions.
6. Technicians cannot approve their own tasks.
7. Unauthorized users cannot access restricted APIs.
8. Use the shared JWT implementation for staff and customers. Include the authenticated user or customer ID as the subject and a server-assigned role claim, including `ADMIN` for administrators and `CUSTOMER` for customers; preserve existing staff roles and permissions.
9. Validate token signature and expiry before using claims for authorization. Enforce permissions on the backend, deny access when the role is not permitted, and never trust a role supplied by the client.
10. Test administrator and customer role claims, permitted and forbidden endpoints for each role, and rejection of forged or expired tokens. Customer authorization must also enforce resource ownership.
11. Staff tokens include the account type. On subsequent authorization checks, enforce the staff account's current role and active status so changes made through P0-06 take effect for existing tokens.
