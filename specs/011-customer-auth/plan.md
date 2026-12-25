# Implementation Plan: Customer Registration and Authentication

**Branch**: `branch_wave_1` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

## Summary
Implement `P0-04` and `P0-05` using Argon2id (`argon2-cffi`) password hashing, JWT (`PyJWT`) with `CUSTOMER` role claims, in-memory login rate limiting, and FastAPI routes (`/api/auth/register`, `/api/auth/login`, `/api/customers/me`).

## Technical Context
- **Language/Version**: Python 3.12+
- **Dependencies**: `argon2-cffi`, `pyjwt`, FastAPI, SQLAlchemy 2, Pydantic Settings
- **Storage**: Existing `customers` table in PostgreSQL (no new tables or salt columns)
- **Testing**: `pytest` + `FastAPI TestClient` with in-memory/mocked repository or SQLite-compatible unit tests
