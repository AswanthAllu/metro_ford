-- Metro Ford Service — PostgreSQL Schema (generated from app/db/models.py)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE SEQUENCE IF NOT EXISTS users_display_code_seq;
CREATE SEQUENCE IF NOT EXISTS service_tasks_display_code_seq;

CREATE TABLE IF NOT EXISTS customers (
	name VARCHAR(150) NOT NULL, 
	email VARCHAR(255), 
	password_hash VARCHAR(255) NOT NULL, 
	phone VARCHAR(30), 
	address TEXT, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS parts (
	part_number VARCHAR(100) NOT NULL, 
	name VARCHAR(150) NOT NULL, 
	category VARCHAR(60), 
	compatible_models JSONB, 
	unit_price NUMERIC(12, 2) NOT NULL, 
	reorder_level INTEGER DEFAULT 5, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (part_number)
);

CREATE TABLE IF NOT EXISTS service_types (
	name VARCHAR(150) NOT NULL, 
	category VARCHAR(30) NOT NULL, 
	estimated_duration INTEGER, 
	base_price NUMERIC(12, 2), 
	id UUID NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS users (
	name VARCHAR(150) NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	password_hash TEXT NOT NULL, 
	role VARCHAR(30) NOT NULL, 
	skills JSONB, 
	is_active BOOLEAN DEFAULT true NOT NULL, 
	display_code VARCHAR(30) DEFAULT 'EMP-' || nextval('users_display_code_seq')::text NOT NULL, 
	username VARCHAR(100), 
	phone VARCHAR(30), 
	role_group VARCHAR(20), 
	bay_number VARCHAR(30), 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (email), 
	UNIQUE (display_code), 
	UNIQUE (username)
);

CREATE TABLE IF NOT EXISTS vehicle_models (
	model_name VARCHAR(100) NOT NULL, 
	variant VARCHAR(100), 
	fuel_type VARCHAR(30) NOT NULL, 
	code VARCHAR(40), 
	year_range VARCHAR(40), 
	body_style VARCHAR(60), 
	engine_options VARCHAR(120), 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (code)
);

CREATE TABLE IF NOT EXISTS chat_sessions (
	owner_customer_id UUID, 
	owner_user_id UUID, 
	title VARCHAR(200), 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_chat_sessions_exactly_one_owner CHECK ((owner_customer_id IS NOT NULL AND owner_user_id IS NULL) OR (owner_customer_id IS NULL AND owner_user_id IS NOT NULL)), 
	FOREIGN KEY(owner_customer_id) REFERENCES customers (id), 
	FOREIGN KEY(owner_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS inventory_stock (
	part_id UUID NOT NULL, 
	on_hand_qty INTEGER NOT NULL, 
	reserved_qty INTEGER NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (part_id), 
	FOREIGN KEY(part_id) REFERENCES parts (id)
);

CREATE TABLE IF NOT EXISTS staff_chat_messages (
	channel VARCHAR(80) NOT NULL, 
	sender_user_id UUID NOT NULL, 
	recipient_user_id UUID, 
	message_text TEXT NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(sender_user_id) REFERENCES users (id), 
	FOREIGN KEY(recipient_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS user_invitations (
	email VARCHAR(255) NOT NULL, 
	full_name VARCHAR(150) NOT NULL, 
	role VARCHAR(30) NOT NULL, 
	token_hash VARCHAR(128) NOT NULL, 
	expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	used_at TIMESTAMP WITHOUT TIME ZONE, 
	created_by_user_id UUID, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (token_hash), 
	FOREIGN KEY(created_by_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS vehicles (
	customer_id UUID NOT NULL, 
	vehicle_model_id UUID NOT NULL, 
	registration_number VARCHAR(30) NOT NULL, 
	manufacturing_year SMALLINT, 
	vin VARCHAR(50), 
	color VARCHAR(40), 
	odometer_km INTEGER, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(customer_id) REFERENCES customers (id), 
	FOREIGN KEY(vehicle_model_id) REFERENCES vehicle_models (id), 
	UNIQUE (registration_number), 
	UNIQUE (vin)
);

CREATE TABLE IF NOT EXISTS bookings (
	customer_id UUID NOT NULL, 
	vehicle_id UUID NOT NULL, 
	service_type_id UUID NOT NULL, 
	booking_date TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	customer_concern TEXT, 
	status VARCHAR(30) NOT NULL, 
	duration_days INTEGER DEFAULT 1 NOT NULL, 
	source VARCHAR(30) DEFAULT 'STAFF' NOT NULL, 
	booking_number VARCHAR(30), 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(customer_id) REFERENCES customers (id), 
	FOREIGN KEY(vehicle_id) REFERENCES vehicles (id), 
	FOREIGN KEY(service_type_id) REFERENCES service_types (id), 
	UNIQUE (booking_number)
);

CREATE TABLE IF NOT EXISTS chat_messages (
	session_id UUID NOT NULL, 
	sender_type VARCHAR(20) NOT NULL, 
	sender_id UUID, 
	agent_name VARCHAR(100), 
	message_text TEXT NOT NULL, 
	metadata_json JSONB, 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(session_id) REFERENCES chat_sessions (id)
);

CREATE TABLE IF NOT EXISTS booking_allocations (
	booking_id UUID NOT NULL, 
	allocation_date DATE NOT NULL, 
	service_category VARCHAR(20) NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_booking_allocation_day UNIQUE (booking_id, allocation_date), 
	FOREIGN KEY(booking_id) REFERENCES bookings (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_orders (
	booking_id UUID NOT NULL, 
	odometer INTEGER NOT NULL, 
	concern TEXT, 
	status VARCHAR(40) NOT NULL, 
	check_in_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	completed_at TIMESTAMP WITHOUT TIME ZONE, 
	service_type VARCHAR(20) DEFAULT 'GENERAL' NOT NULL, 
	initial_notes TEXT, 
	repair_plan_status VARCHAR(30) DEFAULT 'NOT_REQUIRED' NOT NULL, 
	work_summary TEXT, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (booking_id), 
	FOREIGN KEY(booking_id) REFERENCES bookings (id)
);

CREATE TABLE IF NOT EXISTS inspections (
	service_order_id UUID NOT NULL, 
	technician_user_id UUID NOT NULL, 
	odometer_reading INTEGER NOT NULL, 
	findings TEXT, 
	observations TEXT, 
	inspection_status VARCHAR(30) NOT NULL, 
	repair_category_id VARCHAR(60), 
	estimated_days INTEGER, 
	recommended_part_ids JSONB, 
	recorded_at TIMESTAMP WITHOUT TIME ZONE, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id), 
	FOREIGN KEY(technician_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS repair_proposals (
	service_order_id UUID NOT NULL, 
	revision_no INTEGER NOT NULL, 
	items JSONB NOT NULL, 
	estimated_total NUMERIC(12, 2) NOT NULL, 
	manager_status VARCHAR(30) NOT NULL, 
	customer_status VARCHAR(30) NOT NULL, 
	estimated_days INTEGER, 
	notes TEXT, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_repair_proposal_revision UNIQUE (service_order_id, revision_no), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id)
);

CREATE TABLE IF NOT EXISTS service_checklists (
	service_order_id UUID NOT NULL, 
	item_key VARCHAR(60) NOT NULL, 
	label VARCHAR(150) NOT NULL, 
	is_required BOOLEAN DEFAULT true NOT NULL, 
	status VARCHAR(30) DEFAULT 'PENDING' NOT NULL, 
	na_reason TEXT, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_tasks (
	display_code VARCHAR(30) DEFAULT 'TASK-' || nextval('service_tasks_display_code_seq')::text NOT NULL, 
	service_order_id UUID NOT NULL, 
	description TEXT NOT NULL, 
	task_type VARCHAR(30) NOT NULL, 
	required_skill VARCHAR(100), 
	assigned_user_id UUID, 
	status VARCHAR(40) NOT NULL, 
	completion_notes TEXT, 
	rejection_reason TEXT, 
	assigned_at TIMESTAMP WITHOUT TIME ZONE, 
	started_at TIMESTAMP WITHOUT TIME ZONE, 
	completed_at TIMESTAMP WITHOUT TIME ZONE, 
	manager_approved_at TIMESTAMP WITHOUT TIME ZONE, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (display_code), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id), 
	FOREIGN KEY(assigned_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS approvals (
	service_order_id UUID NOT NULL, 
	proposal_id UUID, 
	task_id UUID, 
	approval_type VARCHAR(40) NOT NULL, 
	actor_user_id UUID, 
	actor_customer_id UUID, 
	decision VARCHAR(30) NOT NULL, 
	reason TEXT, 
	decided_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_approvals_exactly_one_actor CHECK ((actor_user_id IS NOT NULL AND actor_customer_id IS NULL) OR (actor_user_id IS NULL AND actor_customer_id IS NOT NULL)), 
	CONSTRAINT ck_approvals_target_type CHECK ((approval_type IN ('PROPOSAL_MANAGER', 'PROPOSAL_CUSTOMER') AND proposal_id IS NOT NULL AND task_id IS NULL) OR (approval_type = 'TASK_COMPLETION' AND task_id IS NOT NULL AND proposal_id IS NULL)), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id), 
	FOREIGN KEY(proposal_id) REFERENCES repair_proposals (id), 
	FOREIGN KEY(task_id) REFERENCES service_tasks (id), 
	FOREIGN KEY(actor_user_id) REFERENCES users (id), 
	FOREIGN KEY(actor_customer_id) REFERENCES customers (id)
);

CREATE TABLE IF NOT EXISTS parts_reservations (
	part_id UUID NOT NULL, 
	service_order_id UUID NOT NULL, 
	task_id UUID, 
	quantity INTEGER NOT NULL, 
	status VARCHAR(30) NOT NULL, 
	reserved_by_user_id UUID, 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(part_id) REFERENCES parts (id), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id), 
	FOREIGN KEY(task_id) REFERENCES service_tasks (id), 
	FOREIGN KEY(reserved_by_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
	part_id UUID NOT NULL, 
	service_order_id UUID, 
	task_id UUID, 
	transaction_type VARCHAR(30) NOT NULL, 
	quantity INTEGER NOT NULL, 
	action_type VARCHAR(30), 
	reason TEXT, 
	actor_user_id UUID, 
	idempotency_key VARCHAR(100), 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(part_id) REFERENCES parts (id), 
	FOREIGN KEY(service_order_id) REFERENCES service_orders (id), 
	FOREIGN KEY(task_id) REFERENCES service_tasks (id), 
	FOREIGN KEY(actor_user_id) REFERENCES users (id), 
	UNIQUE (idempotency_key)
);

CREATE INDEX IF NOT EXISTS ix_staff_chat_messages_channel ON staff_chat_messages (channel);
CREATE INDEX IF NOT EXISTS ix_booking_allocations_allocation_date ON booking_allocations (allocation_date);
