"""ORM 模型：与 migrations/*.sql 保持一致。"""
from __future__ import annotations

from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    login_key: Mapped[str] = mapped_column("api_key", String(120), nullable=False, unique=True)


class Specimen(Base):
    __tablename__ = "specimens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    accession_no: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    family: Mapped[str] = mapped_column(String(60), nullable=False)
    genus: Mapped[str] = mapped_column(String(80), nullable=False)
    species: Mapped[str] = mapped_column(String(120), nullable=False)
    collector: Mapped[str] = mapped_column(String(80), nullable=False)
    locality: Mapped[str] = mapped_column(Text, nullable=False)
    collection_date: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    updated_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_by: Mapped[str] = mapped_column(String(80), nullable=False)
    approved_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(80), nullable=True)


class ReviewEvent(Base):
    __tablename__ = "review_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    specimen_id: Mapped[int] = mapped_column(Integer, ForeignKey("specimens.id"), nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    actor: Mapped[str] = mapped_column(String(80), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    command_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)


class ApproveCommand(Base):
    __tablename__ = "approve_commands"
    __table_args__ = (UniqueConstraint("specimen_id", "command_id", name="uq_approve_command"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    specimen_id: Mapped[int] = mapped_column(Integer, ForeignKey("specimens.id"), nullable=False)
    command_id: Mapped[str] = mapped_column(String(128), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    receipt_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)


class UserContext(Base):
    __tablename__ = "user_contexts"

    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), primary_key=True)
    last_specimen_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status_filter: Mapped[str | None] = mapped_column(String(20), nullable=True)
    family_filter: Mapped[str | None] = mapped_column(String(60), nullable=True)
    collector_filter: Mapped[str | None] = mapped_column(String(80), nullable=True)
    updated_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
