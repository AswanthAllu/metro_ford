# F6-01: Authentication and permission-aware navigation

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P0-03`, `P0-04`, `P0-05`

## User Story
As a dealership staff member or customer, I want to sign in and see only the portal areas available to my account so that I can securely use the appropriate workflows.

## Acceptance Criteria
1. The sign-in form accepts an email or username and password, provides a remember-me option, and displays authentication errors without clearing the entered identifier.
2. Customers can self-register, request a password reset, and set a password from a valid invitation or reset token using the corresponding authentication APIs.
3. While the current session is being checked, the portal shows a loading state; unauthenticated users are shown the sign-in page.
4. The signed-in user's name, role, and branch are displayed from the authenticated session, and signing out clears the session and returns to sign-in.
5. Navigation entries and protected sections reflect the permissions returned for the signed-in user; an unauthorized section displays an access-denied state.
6. Frontend permission checks are presentation controls only; the UI handles backend authorization failures and does not treat hidden navigation as a security boundary.
