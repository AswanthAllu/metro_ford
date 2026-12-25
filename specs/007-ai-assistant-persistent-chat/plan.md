# Implementation Plan: 007 — AI Assistant & Persistent Chat

## 1. Frontend Plan (Aligned with Existing UI Codebase)
- **Existing Files:**
  - `src/components/AssistantView.tsx` — Session sidebar (`BOOKING` / `SERVICE_ASSISTANCE`), message thread, structured `ChatAction` proposal cards (Confirm Booking / Apply Advisory Plan), and error banner.
  - `src/types/dealer.ts` — `ChatSession`, `ChatMessage`, `ChatAction`, `ChatActionStatus`.
  - `server.ts` — Current Express `/api/chat` endpoint using `@google/genai` (`gemini-helium`).
- **Planned Updates:**
  - Migrate `/api/chat` and session persistence from `localStorage` + `server.ts` to FastAPI `/api/chat/sessions/*` endpoints backed by PostgreSQL.
  - Add Inventory Query and Scheduling Help quick-prompt chips in `AssistantView.tsx`.

## 2. Backend Plan (FastAPI)
- **Routes (`app/api/chat.py`):**
  - `POST /api/chat/sessions`, `GET /api/chat/sessions`, `DELETE /api/chat/sessions/{id}`
  - `GET /api/chat/sessions/{id}/messages`, `POST /api/chat/sessions/{id}/messages`
  - `POST /api/chat/actions/{id}/execute`
- **Services (`app/services/ai_service.py`):**
  - Persist user message before calling Gemini, attach validated context snapshot + tool declarations, validate structured JSON output, and store assistant message + proposed `chat_actions`.

## 3. Database Plan (PostgreSQL)
- Tables: `chat_sessions`, `chat_messages`, `chat_actions`.
- Constraints: `CHECK (chat_type IN ('BOOKING', 'SERVICE_ASSISTANCE'))`, `CHECK (status IN ('PROPOSED', 'APPROVED', 'EXECUTED', 'REJECTED', 'FAILED'))`.
