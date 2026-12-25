# Implementation Plan: 009 — System Architecture & CI/CD Pipeline

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/*`.
- **Planned Updates:**
  - Add `Dockerfile.frontend` (Node 22 build stage -> Nginx Alpine serving `dist/` with SPA fallback).
  - Introduce `src/services/apiClient.ts` using `import.meta.env.VITE_API_BASE_URL` so the React + Vite UI seamlessly connects to the FastAPI backend in Cloud Run.

## 2. Backend Plan (FastAPI)
- **Structure (`backend/`):**
  - `app/main.py` (FastAPI app, CORS, `/api/health`), `app/api/` (routers), `app/services/` (business rules), `app/repositories/` (SQLAlchemy), `alembic/` (migrations).
  - `Dockerfile.backend` (Python 3.12-slim + Uvicorn/Gunicorn).

## 3. Infrastructure & CI/CD Plan
- **Terraform (`infra/terraform/`):**
  - `main.tf`, `cloud_run.tf`, `cloud_sql.tf`, `scheduler.tf`, `secrets.tf`, `monitoring.tf`.
- **GitLab CI/CD (`.gitlab-ci.yml`):**
  - Stages: `validate` -> `test` -> `build` -> `terraform_plan` -> `deploy_gcp`.
