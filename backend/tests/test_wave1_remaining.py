from app.main import app


def test_wave1_routes_are_registered_in_openapi() -> None:
    paths = set(app.openapi()["paths"].keys())
    expected = {
        "/api/auth/register",
        "/api/auth/login",
        "/api/customers/me",
        "/api/customers/me/history",
        "/api/customers/me/notifications",
        "/api/vehicles",
        "/api/vehicles/models",
        "/api/bookings",
        "/api/bookings/capacity",
        "/api/bookings/{booking_id}",
        "/api/bookings/{booking_id}/cancel",
        "/api/bookings/{booking_id}/reschedule",
        "/api/proposals/{proposal_id}",
        "/api/proposals/{proposal_id}/decision",
        "/api/chat/sessions",
        "/api/chat/sessions/{session_id}/messages",
    }
    assert expected.issubset(paths)
