# F6-02: Role-aware operational dashboard

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P1-02`, `P2-04`, `P4-02`, `P5-01`

## User Story
As a dealership staff member, I want an overview tailored to my role so that I can see the operational work and alerts that need attention.

## Acceptance Criteria
1. The dashboard presents relevant operational summaries for the signed-in role, including bookings and capacity, technician tasks, pending approvals, and inventory alerts where applicable.
2. Staff can navigate from dashboard summaries to the related booking, workshop, inventory, or assistant workflow.
3. Dashboard actions that start a booking, check in a vehicle, open a service record, or open an assistant session carry the selected record context into the destination.
4. The dashboard distinguishes empty data from unavailable data and provides a useful loading or error state rather than presenting missing data as a zero-valued result.
5. Dashboard content remains usable at narrow and wide viewport sizes.
