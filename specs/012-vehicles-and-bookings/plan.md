# Implementation Plan: Customer Vehicle Management & Service Booking

**Branch**: `branch_wave_1` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

## Summary
Implement `P1-01` and `P1-02` using the existing `vehicles` and `bookings` SQLAlchemy models, enforcing customer ownership via `get_current_customer`, unique registration numbers, and `CONFIRMED` booking status.
