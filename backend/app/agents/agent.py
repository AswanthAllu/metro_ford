"""Top-level dealership agent orchestrator."""

from sqlalchemy.orm import Session

from app.agents.booking_agent import BookingAgent
from app.agents.service_manager_agent import ServiceManagerAgent
from app.config import Settings


class DealerAgentOrchestrator:
    """Factory/coordinator providing the BookingAgent and ServiceManagerAgent."""

    def __init__(self, session: Session, settings: Settings) -> None:
        self._session = session
        self._settings = settings

    def booking_agent(self) -> BookingAgent:
        return BookingAgent(self._session, self._settings)

    def service_manager_agent(self) -> ServiceManagerAgent:
        return ServiceManagerAgent(self._session, self._settings)
