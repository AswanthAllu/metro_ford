from collections.abc import Iterator
from functools import lru_cache
from uuid import uuid4

from sqlalchemy import ColumnDefault, create_engine, event
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.engine import Engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

from app.config import get_settings


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(_element, _compiler, **_kw):
    return "JSON"


@compiles(PG_UUID, "sqlite")
def _compile_uuid_sqlite(_element, _compiler, **_kw):
    return "CHAR(36)"


@lru_cache
def get_engine() -> Engine:
    url = get_settings().database_url.get_secret_value()
    if url.startswith("sqlite"):
        engine = create_engine(url, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_conn, _conn_rec):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return engine
    return create_engine(url, pool_pre_ping=True)


def init_local_fallback_if_sqlite() -> None:
    """Create tables and seed demo data automatically when running on local SQLite fallback."""
    url = get_settings().database_url.get_secret_value()
    if not url.startswith("sqlite"):
        return

    from app.db.models import Base
    from app.seed.seed_data import seed_database

    for table in Base.metadata.tables.values():
        for col in table.columns:
            if col.server_default is not None and "nextval" in str(col.server_default.arg):
                col.server_default = None
                if col.name == "display_code":
                    col.default = ColumnDefault(lambda _ctx: f"CODE-{uuid4().hex[:6].upper()}")

    engine = get_engine()
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        seed_database(session)


def get_session() -> Iterator[Session]:
    with Session(get_engine()) as session:
        yield session
