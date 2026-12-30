import os
from contextlib import asynccontextmanager

from fastapi import HTTPException
from psycopg.conninfo import make_conninfo
from sqlalchemy import String, URL, make_url, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from .models import Draft, now

if hosted := os.getenv("DATABASE_URL"):
    url = make_url(hosted).set(drivername="postgresql+psycopg")
    conninfo = url.set(drivername="postgresql").render_as_string(hide_password=False)
else:
    password = os.environ["POSTGRES_PASSWORD"]
    conninfo = make_conninfo(host="db", dbname="clausepilot", user="clausepilot", password=password)
    url = URL.create("postgresql+psycopg", username="clausepilot", password=password,
                     host="db", database="clausepilot")
engine = create_async_engine(url, pool_pre_ping=True, pool_size=2, max_overflow=2)
session = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class TemplateRow(Base):
    __tablename__ = "templates"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    payload: Mapped[dict] = mapped_column(JSONB)
    file: Mapped[str | None]


class DraftRow(Base):
    __tablename__ = "drafts"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    payload: Mapped[dict] = mapped_column(JSONB)


async def get_row(db, model, identifier, lock=False):
    row = await db.get(model, identifier, with_for_update=lock)
    if row is None:
        raise HTTPException(404, "Record unavailable.")
    return row


@asynccontextmanager
async def edit(identifier: str, version: int | None = None):
    async with session.begin() as db:
        row = await get_row(db, DraftRow, identifier, lock=True)
        draft = Draft.model_validate(row.payload)
        if version is not None and version != draft.version:
            raise HTTPException(409, "This draft has changed. Refresh to see its latest version.")
        yield draft
        if draft.model_dump() != row.payload:
            draft.updated = now()
            draft.version += 1
            row.payload = draft.model_dump()


async def template_file(identifier: str):
    async with session() as db:
        return (await get_row(db, TemplateRow, identifier)).file


async def all_drafts():
    async with session() as db:
        result = await db.scalars(select(DraftRow.payload).order_by(DraftRow.payload["updated"].astext.desc()))
        return [Draft.model_validate(item) for item in result]
