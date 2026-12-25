# Specification: 006 — Inventory & Parts Management

**Backlog Reference:** `backlog/B-06-inventory-parts-management/item.md`
**Architecture Pillar:** 5. Inventory Management (`Check Part Compatibility -> Verify Stock Availability -> Record Part Usage (Repair/Replace) -> Deduct Stock (if Replaced) -> Track Stock Movement`)

## 1. Overview
Manages the Ford spare parts catalogue, model compatibility mapping, real-time stock verification, low-stock alerts, and transactional stock deduction strictly for `REPLACED` parts with an immutable stock-movement ledger.

## 2. Functional Requirements
- **FR-01 Parts Catalogue & Compatibility:** Store `partNumber`, `name`, `category`, `compatibleModelIds`, `quantityAvailable`, `reorderThreshold`, and `unitPrice`. Verify part-to-vehicle-model compatibility before repair approval and task usage.
- **FR-02 Stock Verification & Low-Stock View:** Highlight `available`, `insufficient`, and `low-stock` (`quantityAvailable <= reorderThreshold`) states.
- **FR-03 Repair vs. Replace Usage:** Technicians record `actionType` (`REPAIRED` | `REPLACED`) and `quantity`.
- **FR-04 Atomic Stock Deduction & Ledger:** Deduct `quantityAvailable` **only** when `actionType === 'REPLACED'`, rejecting deductions that would drop stock below zero. Every receipt, adjustment, and deduction inserts a `StockMovement` row in the same DB transaction.

## 3. Acceptance Criteria
- Recording a `REPAIRED` part leaves `quantityAvailable` unchanged and logs no deduction.
- Recording a `REPLACED` part decrements `quantityAvailable` and creates a `SERVICE_DEDUCTION` movement linked to `serviceRecordId` and `taskId`.
- Parts at or below `reorderThreshold` appear in the Low-Stock dashboard and Inventory view.
