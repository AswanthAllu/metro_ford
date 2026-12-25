# P0-01: Database design and setup

- **Phase:** Phase 0 – Project foundation and database setup
- **Owner:** All / Dev 1

## User Story
As a development team, we need a common database structure to store customers, vehicles, bookings, service orders, technicians, inventory and chat history.

## Acceptance Criteria
1. PostgreSQL database is configured.
2. The 15 core tables and columns below are created with SQLAlchemy models and PostgreSQL foreign keys. Existing MVP requirements for `stock_transactions` and `service_history` are retained; their columns and relationships are not specified by the core schema.
3. The foreign keys and cardinalities below are implemented. Technician and employee references use `users.id`, without a duplicate technician identity structure.
4. PostgreSQL enforces the uniqueness and check constraints below; application validation does not replace database constraints.
5. Database migrations can create and update the schema, including the constraints.
6. Tests exercise the foreign keys, uniqueness constraints, ownership and actor exclusivity, and approval-target rules, including invalid records.

## Core table columns

All IDs are UUIDs. Fields marked nullable may be NULL; a default does not imply NOT NULL. Do not add generic creation or update timestamps to these core tables: retain the workflow timestamps specified below.

### `customers`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `name` | VARCHAR(150) | NOT NULL |
| `email` | VARCHAR(255) | UNIQUE, nullable |
| `password_hash` | VARCHAR(255) | NOT NULL; complete encoded Argon2id hash |

Customer profile and authentication use this table; do not create a separate customer authentication table or salt column. Handle existing customers without passwords through a secure enrollment or reset migration as described in P0-05.

### `vehicle_models`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `model_name` | VARCHAR(100) | NOT NULL |
| `variant` | VARCHAR(100) | Nullable |
| `fuel_type` | VARCHAR(30) | NOT NULL; e.g. Petrol, Diesel, Electric |

### `vehicles`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `customer_id` | UUID | Foreign key, NOT NULL |
| `vehicle_model_id` | UUID | Foreign key, NOT NULL |
| `registration_number` | VARCHAR(30) | UNIQUE, NOT NULL |
| `manufacturing_year` | SMALLINT | Nullable |
| `vin` | VARCHAR(50) | UNIQUE, nullable |

### `users`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `name` | VARCHAR(150) | NOT NULL |
| `email` | VARCHAR(255) | UNIQUE, NOT NULL |
| `password_hash` | TEXT | NOT NULL |
| `role` | VARCHAR(30) | NOT NULL; e.g. MANAGER, TECHNICIAN, ADMIN |
| `skills` | JSONB | Nullable; technician skills |
| `is_active` | BOOLEAN | NOT NULL, DEFAULT TRUE |
| `display_code` | VARCHAR(30) | UNIQUE, NOT NULL; human-readable staff code |

Generate a stable, unique staff display code, such as `EMP-000001`, when creating a user. Backfill existing users with distinct codes in the migration. Keep UUID `id` as the primary key and all staff foreign keys unchanged.

### `service_types`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `name` | VARCHAR(150) | NOT NULL |
| `category` | VARCHAR(30) | NOT NULL; SERVICE, REPAIR, WARRANTY |
| `estimated_duration` | INTEGER | Nullable; minutes |
| `base_price` | NUMERIC(12,2) | Nullable |

### `bookings`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `customer_id` | UUID | Foreign key, NOT NULL |
| `vehicle_id` | UUID | Foreign key, NOT NULL |
| `service_type_id` | UUID | Foreign key, NOT NULL |
| `booking_date` | TIMESTAMP | NOT NULL |
| `customer_concern` | TEXT | Nullable |
| `status` | VARCHAR(30) | NOT NULL |

### `service_orders`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `booking_id` | UUID | Foreign key, UNIQUE, NOT NULL |
| `odometer` | INTEGER | NOT NULL |
| `concern` | TEXT | Nullable |
| `status` | VARCHAR(40) | NOT NULL |
| `check_in_at` | TIMESTAMP | NOT NULL |
| `completed_at` | TIMESTAMP | Nullable |

### `inspections`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `service_order_id` | UUID | Foreign key, NOT NULL |
| `technician_user_id` | UUID | Foreign key, NOT NULL |
| `odometer_reading` | INTEGER | NOT NULL |
| `findings` | TEXT | Nullable |
| `observations` | TEXT | Nullable |
| `inspection_status` | VARCHAR(30) | NOT NULL; IN_PROGRESS, COMPLETED |

### `repair_proposals`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `service_order_id` | UUID | Foreign key, NOT NULL |
| `revision_no` | INTEGER | NOT NULL |
| `items` | JSONB | NOT NULL; recommended repairs and services |
| `estimated_total` | NUMERIC(12,2) | NOT NULL |
| `manager_status` | VARCHAR(30) | NOT NULL |
| `customer_status` | VARCHAR(30) | NOT NULL |

### `service_tasks`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `display_code` | VARCHAR(30) | UNIQUE, NOT NULL; human-readable task code |
| `service_order_id` | UUID | Foreign key, NOT NULL |
| `description` | TEXT | NOT NULL |
| `task_type` | VARCHAR(30) | NOT NULL; SERVICE, REPAIR, INSPECTION |
| `required_skill` | VARCHAR(100) | Nullable |
| `assigned_user_id` | UUID | Foreign key, nullable |
| `status` | VARCHAR(40) | NOT NULL |
| `completion_notes` | TEXT | Nullable |
| `assigned_at` | TIMESTAMP | Nullable |
| `started_at` | TIMESTAMP | Nullable |
| `completed_at` | TIMESTAMP | Nullable |
| `manager_approved_at` | TIMESTAMP | Nullable |

Generate a stable, unique display code, such as `TASK-000001`, for every service task, including general service, repair and inspection tasks. Backfill existing tasks with distinct codes in the migration. Keep UUID `id` as the primary key and task foreign keys unchanged.

### `parts`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `part_number` | VARCHAR(100) | UNIQUE, NOT NULL |
| `name` | VARCHAR(150) | NOT NULL |
| `compatible_models` | JSONB | Nullable; compatible vehicle model IDs |
| `unit_price` | NUMERIC(12,2) | NOT NULL |
| `reorder_level` | INTEGER | DEFAULT 5, nullable |

### `inventory_stock`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `part_id` | UUID | Foreign key, UNIQUE, NOT NULL |
| `on_hand_qty` | INTEGER | NOT NULL |
| `reserved_qty` | INTEGER | NOT NULL |

Available stock is calculated as `on_hand_qty - reserved_qty`, not stored separately.

### `approvals`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `service_order_id` | UUID | Foreign key, NOT NULL |
| `proposal_id` | UUID | Foreign key, nullable |
| `task_id` | UUID | Foreign key, nullable |
| `approval_type` | VARCHAR(40) | NOT NULL; PROPOSAL_MANAGER, PROPOSAL_CUSTOMER, TASK_COMPLETION |
| `actor_user_id` | UUID | Foreign key, nullable |
| `actor_customer_id` | UUID | Foreign key, nullable |
| `decision` | VARCHAR(30) | NOT NULL; APPROVED, REJECTED |
| `reason` | TEXT | Nullable |
| `decided_at` | TIMESTAMP | NOT NULL |

### `chat_sessions`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `owner_customer_id` | UUID | Foreign key, nullable |
| `owner_user_id` | UUID | Foreign key, nullable |
| `title` | VARCHAR(200) | Nullable |

### `chat_messages`

| Column | PostgreSQL type | Constraints |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `session_id` | UUID | Foreign key, NOT NULL |
| `sender_type` | VARCHAR(20) | NOT NULL; CUSTOMER, USER, AI, SYSTEM |
| `sender_id` | UUID | Nullable |
| `agent_name` | VARCHAR(100) | Nullable |
| `message_text` | TEXT | NOT NULL |
| `metadata_json` | JSONB | Nullable |
| `created_at` | TIMESTAMP | NOT NULL; message ordering |

## Foreign keys

| Child table | Foreign key | References |
| --- | --- | --- |
| `vehicles` | `customer_id` | `customers.id` |
| `vehicles` | `vehicle_model_id` | `vehicle_models.id` |
| `bookings` | `customer_id` | `customers.id` |
| `bookings` | `vehicle_id` | `vehicles.id` |
| `bookings` | `service_type_id` | `service_types.id` |
| `service_orders` | `booking_id` | `bookings.id` |
| `inspections` | `service_order_id` | `service_orders.id` |
| `inspections` | `technician_user_id` | `users.id` |
| `repair_proposals` | `service_order_id` | `service_orders.id` |
| `service_tasks` | `service_order_id` | `service_orders.id` |
| `service_tasks` | `assigned_user_id` | `users.id` |
| `inventory_stock` | `part_id` | `parts.id` |
| `approvals` | `service_order_id` | `service_orders.id` |
| `approvals` | `proposal_id` | `repair_proposals.id` |
| `approvals` | `task_id` | `service_tasks.id` |
| `approvals` | `actor_user_id` | `users.id` |
| `approvals` | `actor_customer_id` | `customers.id` |
| `chat_sessions` | `owner_customer_id` | `customers.id` |
| `chat_sessions` | `owner_user_id` | `users.id` |
| `chat_messages` | `session_id` | `chat_sessions.id` |

## Cardinalities and constraints

- Customers have many vehicles and bookings; vehicle models have many vehicles; vehicles and service types have many bookings.
- A booking has zero or one service order. Enforce `UNIQUE (booking_id)` on `service_orders`.
- Service orders have many inspections, repair proposals, service tasks, and approvals. Users can perform many inspections and be assigned many tasks. Do not make `inspections.service_order_id` unique unless the requirement changes to one inspection per service order.
- A part has zero or one inventory stock record. Enforce `UNIQUE (part_id)` on `inventory_stock`.
- Enforce `UNIQUE (service_order_id, revision_no)` on `repair_proposals` and uniqueness of `vehicles.registration_number`.
- Proposals and tasks can each have many approvals. Every approval has exactly one actor (`actor_user_id` or `actor_customer_id`, not both). In PostgreSQL, require `proposal_id` for `PROPOSAL_MANAGER` and `PROPOSAL_CUSTOMER`, and `task_id` for `TASK_COMPLETION`; reject targets inconsistent with the approval type.
- Customers and employees can each own many chat sessions, but each session has exactly one owner (`owner_customer_id` or `owner_user_id`, not both). A session has many chat messages.
