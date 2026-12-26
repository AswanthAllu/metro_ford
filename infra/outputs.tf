output "metro_ford_artifact_repo" {
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.metro_ford.repository_id}"
  description = "Artifact Registry repository for Metro Ford container images."
}

output "metro_ford_backend_url" {
  value       = var.enable_cloud_run ? google_cloud_run_v2_service.metro_ford_backend[0].uri : null
  description = "Cloud Run URL for Metro Ford backend API."
}

output "metro_ford_frontend_url" {
  value       = var.enable_cloud_run ? google_cloud_run_v2_service.metro_ford_frontend[0].uri : null
  description = "Cloud Run URL for Metro Ford frontend portal."
}
