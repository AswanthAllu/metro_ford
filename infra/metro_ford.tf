resource "google_service_account" "metro_ford_backend" {
  account_id   = "metro-ford-backend"
  display_name = "Metro Ford Backend Cloud Run Service Account"
}

resource "google_project_iam_member" "metro_ford_backend_secret_accessor" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.metro_ford_backend.email}"
}

resource "google_project_iam_member" "metro_ford_backend_sql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.metro_ford_backend.email}"
}

resource "google_service_account_iam_member" "ci_sa_act_as_metro_ford_backend" {
  count              = var.ci_service_account_email != "" ? 1 : 0
  service_account_id = google_service_account.metro_ford_backend.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${var.ci_service_account_email}"
}

resource "google_artifact_registry_repository" "metro_ford" {
  location      = var.region
  repository_id = var.artifact_repo_name
  description   = "Docker images for Metro Ford Dealership Service Booking Portal"
  format        = "DOCKER"
}

resource "google_cloud_run_v2_service" "metro_ford_backend" {
  count               = var.enable_cloud_run ? 1 : 0
  name                = var.backend_service_name
  location            = var.region
  deletion_protection = false

  depends_on = [
    google_secret_manager_secret_version.metro_ford_database_url,
    google_secret_manager_secret_version.metro_ford_jwt_secret,
    google_secret_manager_secret_iam_member.metro_ford_database_url_accessor,
    google_secret_manager_secret_iam_member.metro_ford_jwt_secret_accessor,
    google_service_account_iam_member.ci_sa_act_as_metro_ford_backend,
  ]

  template {
    service_account = google_service_account.metro_ford_backend.email

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.metro_ford.repository_id}/metro-ford-backend:${var.image_tag}"

      ports {
        container_port = 4000
      }

      env {
        name  = "ALLOW_SQLITE_FALLBACK"
        value = "false"
      }

      env {
        name  = "COOKIE_SECURE"
        value = "true"
      }

      env {
        name  = "CORS_ORIGINS"
        value = var.cors_origins
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = var.db_secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "JWT_SECRET_KEY"
        value_source {
          secret_key_ref {
            secret  = var.jwt_secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        http_get {
          path = "/api/health"
          port = 4000
        }
      }
    }

    dynamic "vpc_access" {
      for_each = var.vpc_subnet != "" ? [1] : []
      content {
        network_interfaces {
          network    = var.vpc_network != "" && var.vpc_network != "default" ? var.vpc_network : null
          subnetwork = var.vpc_subnet
        }
        egress = "PRIVATE_RANGES_ONLY"
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "metro_ford_backend_invoker" {
  count    = var.enable_cloud_run ? 1 : 0
  location = google_cloud_run_v2_service.metro_ford_backend[0].location
  name     = google_cloud_run_v2_service.metro_ford_backend[0].name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

resource "google_cloud_run_v2_service" "metro_ford_frontend" {
  count               = var.enable_cloud_run ? 1 : 0
  name                = var.frontend_service_name
  location            = var.region
  deletion_protection = false

  depends_on = [
    google_service_account_iam_member.ci_sa_act_as_metro_ford_backend,
  ]

  template {
    service_account = google_service_account.metro_ford_backend.email

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.metro_ford.repository_id}/metro-ford-frontend:${var.image_tag}"

      ports {
        container_port = 8080
      }

      env {
        name  = "BACKEND_URL"
        value = google_cloud_run_v2_service.metro_ford_backend[0].uri
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "metro_ford_frontend_invoker" {
  count    = var.enable_cloud_run ? 1 : 0
  location = google_cloud_run_v2_service.metro_ford_frontend[0].location
  name     = google_cloud_run_v2_service.metro_ford_frontend[0].name
  role     = "roles/run.invoker"
  member   = "allUsers"
}
