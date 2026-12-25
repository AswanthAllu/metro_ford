"""Shared Vertex AI configuration and cached client factory for all dealership agents."""

from functools import lru_cache
import inspect
from typing import Any, Callable

from app.config import Settings


def make_genai_tools(bound_methods: list[Callable[..., Any]]) -> list[Callable[..., Any]]:
    """Wrap bound tool methods as plain functions so google-genai can deepcopy configs."""
    wrapped: list[Callable[..., Any]] = []
    for bound_method in bound_methods:
        sig = inspect.signature(bound_method)

        def _make_wrapper(fn: Callable[..., Any], fn_sig: inspect.Signature) -> Callable[..., Any]:
            def _wrapper(*args: Any, **kwargs: Any) -> Any:
                return fn(*args, **kwargs)

            _wrapper.__name__ = fn.__name__
            _wrapper.__qualname__ = fn.__name__
            _wrapper.__doc__ = fn.__doc__
            _wrapper.__annotations__ = dict(getattr(fn, "__annotations__", {}))
            _wrapper.__signature__ = fn_sig  # type: ignore[attr-defined]
            return _wrapper

        wrapped.append(_make_wrapper(bound_method, sig))
    return wrapped


@lru_cache(maxsize=4)
def get_vertex_client(project_id: str, location: str) -> Any:
    """Reuse a single Vertex AI client and HTTP connection pool across requests."""
    from google import genai
    from google.genai import types

    return genai.Client(
        vertexai=True,
        project=project_id,
        location=location,
        http_options=types.HttpOptions(timeout=15000),
    )


def is_vertex_configured(settings: Settings) -> bool:
    """Return True when Vertex AI project configuration is present."""
    return bool(settings.vertex_project_id and settings.vertex_project_id.strip())
