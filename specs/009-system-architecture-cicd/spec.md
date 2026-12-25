# Specification: 009 — System Architecture & CI/CD Pipeline

**Backlog Reference:** `backlog/B-09-system-architecture-cicd/item.md`
**Architecture Pillar:** 8. System Architecture & CI/CD Pipeline (`Frontend (React + Vite) -> Backend (FastAPI) -> Database (PostgreSQL) -> Docker Containers -> Google Cloud Run -> GitLab CI/CD (Terraform) -> Deploy & Monitor (GCP)`)

## 1. Overview
Defines the production deployment, containerization, infrastructure-as-code, and CI/CD pipeline for Metro Ford Service on Google Cloud Platform.

## 2. Functional & Non-Functional Requirements
- **FR-01 Frontend Container:** React 19 + Vite + Tailwind CSS v4 SPA (built from existing `src/`) served via Nginx or static Cloud Run container, configured with `VITE_API_BASE_URL`.
- **FR-02 Backend Container:** Python FastAPI service with SQLAlchemy/Alembic migrations, Pydantic validation, structured JSON error envelopes (`400/404/409/422`), and `/api/health` readiness probe.
- **FR-03 PostgreSQL Database:** Cloud SQL (PostgreSQL 16) with transactional integrity, unique constraints, and automated backups.
- **FR-04 Terraform Infrastructure:** Provision Cloud Run services (frontend & backend), Cloud SQL instance, Cloud Scheduler job (for B-08 Workforce Re-planning), Artifact Registry, and Secret Manager (`GEMINI_API_KEY`, `DATABASE_URL`).
- **FR-05 GitLab CI/CD Pipeline:** Automated stages for `lint` (`tsc --noEmit`, `ruff`), `test` (`pytest`, `vitest`), `build` (Docker images), `infra` (`terraform plan/apply`), and `deploy` (Cloud Run rollout + GCP Cloud Monitoring alerts).

## 3. Acceptance Criteria
- `docker compose up` runs Frontend, FastAPI Backend, and PostgreSQL locally.
- GitLab CI pipeline passes lint, unit/integration tests, and builds reproducible container images.
- Cloud Run services expose `/api/health` and emit structured logs to GCP Cloud Logging & Monitoring.
