# P4-02: Inventory availability

- **Phase:** Phase 4 – Inventory management and repair execution
- **Owner:** Dev 2

## User Story
As an Inventory Manager, I want to see available spare-parts quantities.

## Acceptance Criteria
1. Display physical stock (`on_hand_qty`).
2. Display reserved stock (`reserved_qty`).
3. Display available stock (`Available Stock = On Hand Stock - Reserved Stock`).
4. Identify low-stock parts.
5. Prevent negative available quantities.
6. `inventory_stock.part_id` references `parts.id` and is unique in PostgreSQL, allowing at most one stock record per part.
