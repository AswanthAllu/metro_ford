# Data Model: Backend and Database Model Foundation

The authoritative column types, nullability, foreign keys, and cardinalities are in [P0-01](../../backlog/wave0/P0-01-database-design-setup/item.md).

The model contains customers, vehicle models, vehicles, staff users, service types, bookings, service orders, inspections, repair proposals, service tasks, parts, inventory stock, approvals, chat sessions, and chat messages. Staff references point to users. The approval and chat-session checks express the required exclusive actor, target, and owner rules.

User and service-task display codes use independent database sequences. No separate stock-transaction or service-history table is defined. Schema creation and migration are not included in this increment.
