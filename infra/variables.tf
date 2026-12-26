variable "project_id" {
  type        = string
  description = "The team's GCP project, assigned by CloudOps. Set by the TF_VAR_project_id CI/CD variable; not committed."
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "Region for regional resources."
}

variable "artifact_repo_name" {
  type        = string
  default     = "metro-ford-service"
  description = "Artifact Registry repository ID for Metro Ford images."
}

variable "backend_service_name" {
  type        = string
  default     = "metro-ford-backend"
  description = "Cloud Run service name for the Metro Ford backend."
}

variable "frontend_service_name" {
  type        = string
  default     = "metro-ford-frontend"
  description = "Cloud Run service name for the Metro Ford frontend."
}

variable "image_tag" {
  type        = string
  default     = "v1"
  description = "Docker image tag built by Kaniko."
}

variable "db_secret_id" {
  type        = string
  default     = "metro-ford-database-url"
  description = "Secret Manager secret ID storing the dealership-booking PostgreSQL DATABASE_URL."
}

variable "jwt_secret_id" {
  type        = string
  default     = "metro-ford-jwt-secret"
  description = "Secret Manager secret ID storing the JWT signing key."
}

variable "database_url" {
  type        = string
  sensitive   = true
  description = "PostgreSQL connection string for dealership-booking. Set via masked TF_VAR_database_url in GitLab CI/CD."
}

variable "jwt_secret_key" {
  type        = string
  sensitive   = true
  description = "32+ char JWT signing key. Set via masked TF_VAR_jwt_secret_key in GitLab CI/CD."
}

variable "vpc_network" {
  type        = string
  default     = ""
  description = "Shared VPC network name/path for Direct VPC egress to Cloud SQL private IP."
}

variable "vpc_subnet" {
  type        = string
  default     = ""
  description = "Shared VPC subnetwork name/path for Direct VPC egress to Cloud SQL private IP."
}

variable "cors_origins" {
  type        = string
  default     = "*"
  description = "Allowed CORS origins for the Metro Ford backend."
}

variable "enable_cloud_run" {
  type        = bool
  default     = false
  description = "Set true via TF_VAR_enable_cloud_run after the first build pushes backend and frontend images to Artifact Registry."
}

variable "ci_service_account_email" {
  type        = string
  default     = ""
  description = "CI/CD service account email granted roles/iam.serviceAccountUser on metro-ford-backend (set via TF_VAR_ci_service_account_email)."
}
