"""Shared Vertex AI configuration and cached client factory for all dealership agents."""

from functools import lru_cache
from typing import Any

from app.config import Settings


@lru_cache(maxsize=4)
def get_vertex_client(project_id: str, location: str) -> Any:
    """Reuse a single Vertex AI client and HTTP connection pool across requests."""
    from google import genai
    from google.genai import types

    return genai.Client(
        vertexai=True,
        project=project_id,
        location=location,
        http_options=types.HttpOptions(timeout=5000),
    )


def is_vertex_configured(settings: Settings) -> bool:
    """Return True when Vertex AI project configuration is present."""
    return bool(settings.vertex_project_id and settings.vertex_project_id.strip())
