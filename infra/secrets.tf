resource "google_secret_manager_secret" "metro_ford_database_url" {
  secret_id = var.db_secret_id

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "metro_ford_database_url" {
  secret      = google_secret_manager_secret.metro_ford_database_url.id
  secret_data = var.database_url
}

resource "google_secret_manager_secret_iam_member" "metro_ford_database_url_accessor" {
  secret_id = google_secret_manager_secret.metro_ford_database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.metro_ford_backend.email}"
}

resource "google_secret_manager_secret" "metro_ford_jwt_secret" {
  secret_id = var.jwt_secret_id

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "metro_ford_jwt_secret" {
  secret      = google_secret_manager_secret.metro_ford_jwt_secret.id
  secret_data = var.jwt_secret_key
}

resource "google_secret_manager_secret_iam_member" "metro_ford_jwt_secret_accessor" {
  secret_id = google_secret_manager_secret.metro_ford_jwt_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.metro_ford_backend.email}"
}
