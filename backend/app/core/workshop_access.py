from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permissions import AuthenticatedActor
from app.db.models import ServiceOrder, ServiceTask


def require_assigned_order(session: Session, actor: AuthenticatedActor, order_id: UUID) -> None:
    if actor.role != "TECHNICIAN":
        return
    order = session.get(ServiceOrder, order_id)
    if (
        order is None
        or actor.role_group not in ("GENERAL", "REPAIR")
        or order.service_type not in (actor.role_group, "BOTH")
        or session.scalar(
            select(ServiceTask.id).where(
                ServiceTask.service_order_id == order_id,
                ServiceTask.assigned_user_id == actor.id,
                ServiceTask.task_type == actor.role_group,
            )
        ) is None
    ):
        raise HTTPException(status_code=403, detail="Service order is not assigned to this technician.")


def require_assigned_task(session: Session, actor: AuthenticatedActor, task: ServiceTask) -> None:
    if actor.role == "TECHNICIAN":
        if task.assigned_user_id != actor.id or task.task_type != actor.role_group:
            raise HTTPException(status_code=403, detail="Task is not assigned to this technician.")
        require_assigned_order(session, actor, task.service_order_id)
