# P6-03: Retrieve conversation history

- **Phase:** Phase 6 – AI assistant, chat history and workforce scheduling
- **Owner:** Dev 3

## User Story
As a user, I want to reopen my previous conversation.

## Acceptance Criteria
1. User can list their conversations (`chat_sessions`).
2. User can open an existing conversation.
3. Messages are returned in chronological order.
4. Sender information is displayed, along with the agent name when present.
5. Access is restricted to authorized conversation owners.
6. Ownership is determined by the session's customer or employee foreign key; a session cannot belong to both.
