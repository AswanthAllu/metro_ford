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
