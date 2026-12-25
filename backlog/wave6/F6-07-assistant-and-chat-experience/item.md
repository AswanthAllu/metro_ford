# F6-07: Assistant and chat experience

- **Phase:** Frontend Wave 6 – Portal Experience and Workflow Integration
- **Owner:** Frontend team
- **Depends On:** `P6-01`, `P6-02`, `P6-03`

## User Story
As a customer or staff member, I want to chat with the appropriate service assistant and review its proposed actions so that I can get help without allowing unapproved changes.

## Acceptance Criteria
1. Users can create, select, and delete chat sessions and see the messages associated with the selected session.
2. The assistant screen supports booking and service-assistance contexts and displays responses, recommendations, follow-up questions, and request errors distinctly.
3. Proposed booking or repair-plan actions show the relevant details and offer explicit approve and reject actions before execution.
4. The UI displays the result of an approved action, including a backend rejection, and does not present a failed action as completed.
5. Conversation history is loaded for the current user from the history service and remains available when the user returns to the session.
6. Contextual links from a booking or service record open the matching assistant session or create one with that context.
