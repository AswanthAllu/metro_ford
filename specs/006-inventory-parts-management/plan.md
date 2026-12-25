# Implementation Plan: 006 — Inventory & Parts Management

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/InventoryView.tsx` — Parts catalogue table, low-stock alert panel, stock receipt/adjustment modal, add-part modal, and stock movement history table.
  - `src/components/WorkshopView.tsx` — Part compatibility badge and `REPAIRED` vs `REPLACED` usage logger on active tasks.
  - `src/components/DashboardView.tsx` — Low-stock parts KPI card.
  - `src/types/dealer.ts` — `Part`, `ServicePartUsage`, `StockMovement`, `PartActionType`, `StockMovementType`.
- **Planned Updates:**
  - Wire `InventoryView` stock adjustment and part creation to FastAPI endpoints.
  - Enforce compatibility warning/block in `WorkshopView` if a selected part is not in `compatibleModelIds` for the vehicle.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/inventory.py`):**
  - `GET /api/inventory/parts`, `GET /api/inventory/parts/{id}`, `POST /api/inventory/parts`
  - `GET /api/inventory/availability`, `GET /api/inventory/low-stock`, `GET /api/inventory/stock-movements`
  - `PATCH /api/inventory/parts/{id}/stock`
- **Services (`app/services/inventory_service.py`):**
  - Transactional `SELECT FOR UPDATE` on `parts` row during `REPLACED` deduction + insert into `stock_movements`.

## 3. Database Plan (PostgreSQL)
- Tables: `parts`, `model_parts` (join table), `service_parts`, `stock_movements`.
- Constraints: `UNIQUE(part_number)` on `parts`; `CHECK (quantity_available >= 0)`.
