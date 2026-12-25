# P4-05: Create repair tasks

- **Phase:** Phase 4 – Inventory management and repair execution
- **Owner:** Dev 2

## User Story
As a Service Manager, I want to create executable tasks from customer-approved repair items.

## Acceptance Criteria
1. Each item in an accepted customer repair proposal can create a task.
2. A rejected proposal cannot create executable tasks; all item-level task creation is prohibited.
3. Tasks contain descriptions and required skills.
4. Tasks are linked to the Service Order.
5. Tasks remain blocked until required parts are reserved or an authorized exception is recorded.
6. `service_tasks.service_order_id` references `service_orders.id`; assigned technicians are referenced through `assigned_user_id` to `users.id`.
7. Task creation and parts reservation are performed in one transaction with P4-03.
