# Infrastructure & CI/CD Contracts: 009 — System Architecture & CI/CD Pipeline

## Health Check Contract (`GET /api/health`)
Response (`200 OK`):
```json
{
  "ok": true,
  "service": "metro-ford-api",
  "database": "connected",
  "aiConfigured": true,
  "version": "1.0.0"
}
```

## GitLab CI/CD Pipeline Stages (`.gitlab-ci.yml`)
1. `validate`: `npm run lint` (`tsc --noEmit`), `ruff check backend/`
2. `test`: `pytest backend/tests`, `npm run build`
3. `build`: Build & push `frontend` and `backend` images to GCP Artifact Registry
4. `infra`: `terraform init && terraform plan` (manual or protected branch `terraform apply`)
5. `deploy`: `gcloud run deploy` for frontend & backend + verify `/api/health`
