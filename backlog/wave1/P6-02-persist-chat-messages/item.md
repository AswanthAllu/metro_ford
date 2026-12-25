# P6-02: Persist all chat messages

- **Phase:** Phase 6 – AI assistant, chat history and workforce scheduling
- **Owner:** Dev 3

## User Story
As a user, I want my entire AI conversation to be stored so I can retrieve previous messages.

## Acceptance Criteria
1. Every user message is stored in `chat_messages`.
2. Every AI response is stored in `chat_messages`.
3. Every message has a `session_id`.
4. Every message has a `sender_type` (`CUSTOMER` | `USER` | `AI` | `SYSTEM`).
5. `agent_name` is nullable and identifies the agent when recorded (for example, `BOOKING_ASSISTANT` or `REPAIR_ANALYSIS_AGENT`).
6. Messages are stored chronologically.
7. Different agents can be associated with different turns.
8. Conversation history can be retrieved.
9. Unauthorized users cannot access other users' conversations.
10. Sensitive credentials and tokens are never stored in chat messages.
11. `chat_messages.session_id` references `chat_sessions.id`. Each session has exactly one owner, referenced by either `owner_customer_id` or `owner_user_id`; PostgreSQL rejects sessions with both or neither.
