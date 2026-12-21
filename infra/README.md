# infra/

Terraform for the team's Google Cloud project. CI plans and applies it on MARS; nobody applies it from a laptop.

## How a change reaches Google Cloud

1. Change `.tf` files on a branch. Before pushing, run `terraform fmt -recursive` and `terraform validate` in `infra/`
   (CI fails on unformatted files).
2. Open a merge request. Its pipeline runs `preflight` → `infra:validate` → `infra:plan`; read the plan in the
   `infra:plan` job log. Apply never runs on a merge request.
3. Merge to `main`. The pipeline on `main` plans again.
4. If the plan is what you expect, start `infra:apply` by hand (CI/CD → Pipelines → the pipeline → play button).

If an apply fails part-way, run the pipeline again for a fresh plan; don't retry the old apply job (its plan is stale).

The jobs come from the CloudOps catalog component `gcp-reusable-flows/terraform-plan-apply`, pinned in
`.gitlab-ci.yml`. CI signs in to Google Cloud through Workload Identity Federation as the repo's CI service account;
there are no keys. That account can only manage the team's own project and its own prefix in the state bucket.

## Files

| File | What it holds |
|------|---------------|
| `backend.tf` | GCS state backend; bucket and prefix come from CI variables |
| `providers.tf` | Terraform and Google provider versions; the project is its own quota project |
| `variables.tf` | `project_id` (from the `TF_VAR_project_id` CI variable) and `region` |
| `main.tf` | The team's resources (empty to start; add more `.tf` files as needed) |
| `storage_test.tf` | Temporary onboarding smoke test: one Cloud Storage bucket. Remove once proven |
| `outputs.tf` | Outputs shown at the end of apply |

## One-time setup per repo (organizers and CloudOps)

1. CloudOps onboards the repo: GCP project, CI service account, Workload Identity provider for this repo's exact path,
   state prefix, enabled APIs.
2. Turn on CI/CD for the project (Settings → General → Visibility, project features, permissions → CI/CD).
3. Add the project CI/CD variables (Settings → CI/CD → Variables): `WIF_PROVIDER`, `WIF_AUDIENCE`, `PLATFORM_CI_SA`,
   `TF_VAR_project_id`, `TF_STATE_BUCKET`, `TF_STATE_PREFIX`. The `preflight` job fails and names any that are missing.
4. Merge to `main`, run `infra:apply` and check that the bucket `<project_id>-onboarding-smoke-test` exists
   (Cloud Storage → Buckets). Then delete `storage_test.tf` in a second merge request and apply again: that proves the
   delete path and leaves `infra/` empty for the team.

## What the CI service account can use

Cloud Run, BigQuery, Cloud Storage, Vertex AI, Cloud Scheduler, Filestore, Cloud SQL, Cloud Build, Secret Manager and
Pub/Sub, plus Artifact Registry (images) and creating the app's own runtime service accounts. To deploy something that
runs as one of those accounts (Cloud Run, Scheduler, Build, Vertex AI), grant the CI account roles/iam.serviceAccountUser
on that runtime account in Terraform (google_service_account_iam_member); it has no project-wide actAs.
It can give those accounts project-level roles only from a fixed list (run.invoker, bigquery.dataEditor,
storage.objectUser, aiplatform.user, cloudsql.client, secretmanager.secretAccessor, pubsub.publisher/subscriber,
logging.logWriter, ...); any other role is rejected. Prefer granting on the resource itself (a bucket, a secret, a
topic) where you can. Anything else (load balancers, other roles, ...) needs a request to CloudOps first.

## Rules

- The CI service account cannot enable APIs. If Terraform fails with "API has not been used in project … or it is
  disabled", ask CloudOps to enable it; don't work around it.
- Never commit state, plan files, keys or `*.tfvars` with real values.
