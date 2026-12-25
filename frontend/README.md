<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/e55dc137-28ca-4ee8-b092-321a5987dbc6

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Role portals

After JWT authentication, the frontend redirects to the portal for the role
returned by `/api/auth/me`. Technician accounts also require a `GENERAL` or
`REPAIR` role group. Portal URLs can be opened directly; production hosting
must serve `index.html` for client-side portal paths. Authorization and data
scoping are also enforced by the backend.

Set `VITE_API_BASE_URL` when the API is hosted at a different origin; otherwise
the frontend uses the same origin. Cross-origin deployments must allow
credentialed requests from the frontend origin.

Run route tests with `node --import tsx --test tests\portalRoutes.test.ts`,
type checking with `npm run lint`, and the production build with `npm run build`.

The current backend does not provide endpoints to create roles, update role
permissions, or create branches. Those admin operations cannot be completed
until those APIs exist. The current audit-log endpoint returns a fixed empty
list and the branch endpoint returns fixed data, so those views are not
exposed as operational records. Dedicated staff notifications and inventory
reports also require backend support.

For General Service conversion, the customer decides on the latest proposal
before the Service Manager reviews it. The manager selects a repair start date
and checks capacity before conversion. PostgreSQL rechecks and locks every
repair day when committing the booking and allocations; SQLite conversion is
disabled because it cannot provide the same locking guarantees. Apply backend
migration `0003_service_plus_allocations` before using this workflow.

The backend conversion tests require a disposable PostgreSQL cluster on
`127.0.0.1:47931` with a `portal_test` role and `conversion_tests` database.
Set `PORTAL_CONVERSION_TEST_URL` to
`postgresql+psycopg://portal_test@127.0.0.1:47931/conversion_tests` when running
`backend\tests\test_service_conversion.py`. Set `DATABASE_URL` to the same
isolated URL and provide a test-only `JWT_SECRET_KEY`; run from a directory
without a project `.env`. The tests create and drop isolated schemas and skip
unless that exact test URL is explicitly provided; never use this configuration
for a shared database.
