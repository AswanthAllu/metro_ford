# P4-04: Record actual parts consumption

- **Phase:** Phase 4 – Inventory management and repair execution
- **Owner:** Dev 2

## User Story
As a technician, I want to record the parts actually used during repair.

## Acceptance Criteria
1. Technician can record actual parts used.
2. Actual consumption is linked to the repair task.
3. Consumed quantity reduces physical stock (`on_hand_qty`).
4. Corresponding reserved quantity (`reserved_qty`) is released.
5. Unused reservations can be released.
6. Every stock movement is recorded in `stock_transactions`.
7. Duplicate requests cannot deduct the same stock twice.
