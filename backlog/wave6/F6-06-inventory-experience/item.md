# F6-06: Parts and inventory experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P4-01`, `P4-02`

## User Story
As an Inventory Manager, I want to manage the parts catalogue and stock so that staff can see current availability and inventory changes.

## Acceptance Criteria
1. The inventory screen presents part number, name, category, compatible vehicle models, available quantity, reorder threshold, and unit price.
2. The screen identifies parts at or below their reorder threshold and makes the current availability understandable.
3. Authorized staff can add a part with its catalogue and compatibility details and receive validation feedback for invalid or duplicate values.
4. Authorized staff can record supported stock receipts or adjustments with a quantity and reason.
5. After a successful stock change, the displayed quantity and movement history reflect the service response; a rejected change does not appear successful.
6. The screen provides clear empty, loading, and error states.
