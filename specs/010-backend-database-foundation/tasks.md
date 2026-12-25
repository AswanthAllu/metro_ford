# Tasks: Backend and Database Model Foundation

**Input**: [spec.md](spec.md), [plan.md](plan.md), and P0-01.

## Setup

- [x] T001 Define backend dependencies and environment example in `backend/pyproject.toml` and `backend/.env.example`.
- [x] T002 Remove the two unspecified table requirements from `backlog/`.

## User Story 1 - Backend readiness

- [x] T003 [US1] Configure the application, connection, and readiness endpoint in `backend/app/`.
- [ ] T004 [US1] Test readiness, validation, and error handling in `backend/tests/`.

## User Story 2 - Database models

- [x] T005 [US2] Implement the 15 core models and constraints in `backend/app/db/models.py`.
- [ ] T006 [US2] Test PostgreSQL model definitions and display-code generation in `backend/tests/`.

## Completion

- [ ] T007 Document setup and run focused verification without changing a shared database.
