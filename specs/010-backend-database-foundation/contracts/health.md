# Health Contract

`GET /api/health` checks the configured database connection.

- `200`: `{"ok": true, "service": "metro-ford-api", "database": "connected", "aiConfigured": false, "version": "0.1.0"}`. `aiConfigured` reflects whether a nonempty AI key is configured; it does not indicate that an AI integration exists.
- `503`: `{"error": {"code": 503, "message": "Database is unavailable"}}`.

The response must not expose connection details or credentials. Interactive OpenAPI documentation is available at `/docs`.
