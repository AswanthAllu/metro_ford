# Tasks: Customer Registration and Authentication

- [x] T001 Create Speckit spec, plan, and tasks in `specs/011-customer-auth/`
- [ ] T002 Add `argon2-cffi` and `pyjwt` to `backend/pyproject.toml` and JWT/rate-limit settings to `backend/app/config.py`
- [ ] T003 Create `backend/app/core/security.py` with `hash_password()`, `verify_password()`, `check_needs_rehash()`, and JWT encode/decode helpers
- [ ] T004 Create `backend/app/repositories/customer.py` and `backend/app/services/auth.py`
- [ ] T005 Create `backend/app/api/auth.py` (`/api/auth/register`, `/api/auth/login`) and `backend/app/api/customers.py` (`/api/customers/me`) and wire into `backend/app/main.py`
- [ ] T006 Create `backend/tests/test_auth.py` and run `pytest`
