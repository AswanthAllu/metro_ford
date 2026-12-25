# F6-08: Administration and access-management experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P0-03`, `P0-06`

## User Story
As a dealership administrator, I want a permission-protected portal for managing staff access and reviewing administrative activity so that changes are traceable and understandable.

## Acceptance Criteria
1. Authorized administrators can browse employee accounts and use available role, branch, and status filters.
2. The employee creation flow collects the supported identity, employment, branch, role, and account-status information and clearly reports the created account or service errors.
3. Administrators can change an employee role only after selecting the new role and providing the required reason; the UI displays the outcome returned by the service.
4. The role-management and permission-matrix screens show protected system roles and available permissions, and make save results and validation failures explicit.
5. Administrators can create branches and custom roles using the supported forms and receive clear success or failure feedback.
6. Administrative activity and audit entries are presented read-only with their available actor, action, target, branch, reason, and timestamp fields.
7. Users without the required administrative permission cannot access the administration screen; backend authorization remains authoritative.
