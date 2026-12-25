from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Customer


class CustomerRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_by_id(self, customer_id: UUID) -> Customer | None:
        return self._session.get(Customer, customer_id)

    def get_by_email(self, email: str) -> Customer | None:
        stmt = select(Customer).where(Customer.email == email)
        return self._session.scalar(stmt)

    def create(self, *, name: str, email: str | None, password_hash: str) -> Customer:
        customer = Customer(name=name, email=email, password_hash=password_hash)
        self._session.add(customer)
        self._session.commit()
        self._session.refresh(customer)
        return customer

    def update_password_hash(self, customer: Customer, password_hash: str) -> Customer:
        customer.password_hash = password_hash
        self._session.commit()
        self._session.refresh(customer)
        return customer

    def update_profile(
        self, customer: Customer, *, name: str | None = None, email: str | None = None
    ) -> Customer:
        if name is not None:
            customer.name = name
        if email is not None:
            customer.email = email
        self._session.commit()
        self._session.refresh(customer)
        return customer
