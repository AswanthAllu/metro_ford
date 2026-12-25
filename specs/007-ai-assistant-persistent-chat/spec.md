# Specification: 007 — AI Assistant & Persistent Chat

**Backlog Reference:** `backlog/B-07-ai-assistant-persistent-chat/item.md`
**Architecture Pillar:** 6. AI Assistant & Chat (`User Query -> AI Assistant (with Tools: Booking Assistance, Inspection Analysis, Repair Suggestions, Inventory Query, Scheduling Help) -> Helpful Response + Persistent Chat History`)

## 1. Overview
Delivers a tool-augmented AI Assistant supporting `BOOKING` and `SERVICE_ASSISTANCE` sessions with persistent message/action history and strict human-in-the-loop safety guardrails.

## 2. Functional Requirements
- **FR-01 Persistent Chat Sessions:** Create, list, reload, and delete `BOOKING` and `SERVICE_ASSISTANCE` chat sessions stored in the database (`chat_sessions`, `chat_messages`, `chat_actions`).
- **FR-02 AI Tools (Read/Propose Only):** Support validated tool/function calls for:
  1. Booking Assistance (customer/vehicle lookup, availability check, booking proposal)
  2. Inspection Analysis (summarize findings & symptoms)
  3. Repair Suggestions (suggest repair category, checks, and preliminary duration)
  4. Inventory Query (check part compatibility & stock levels)
  5. Scheduling Help (suggest earliest open dates & technician workload summary)
- **FR-03 Safety & Confirmation Rules:** AI must never execute raw SQL, auto-confirm bookings, auto-approve repairs, or invent warranty coverage. Proposed actions require explicit user/manager confirmation via validated backend endpoints.
- **FR-04 Graceful Degradation:** If Gemini/LLM is unavailable, return a clear 503/fallback message while keeping all manual workflows 100% operational.

## 3. Acceptance Criteria
- Closing and reopening the app/session preserves all messages and action approval states.
- AI booking proposals only confirm after the user clicks Confirm and the backend returns a `bookingNumber`.
