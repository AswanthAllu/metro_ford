variable "project_id" {
  type        = string
  description = "The team's GCP project, assigned by CloudOps. Set by the TF_VAR_project_id CI/CD variable; not committed."
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "Region for regional resources."
}
