"""SQLite 引擎与会话管理（数据库路径可用 QL_DB_PATH 覆盖）。"""
from __future__ import annotations

import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "herbarium.db"

_engine_cache: dict[str, "object"] = {}
_session_cache: dict[str, sessionmaker] = {}


class Base(DeclarativeBase):
    """声明式基类。"""


def db_path() -> Path:
    raw = os.environ.get("QL_DB_PATH")
    path = Path(raw) if raw else DEFAULT_DB
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def get_engine():
    key = str(db_path())
    engine = _engine_cache.get(key)
    if engine is None:
        engine = create_engine(
            f"sqlite:///{key}",
            connect_args={"check_same_thread": False, "timeout": 15},
            future=True,
        )
        _engine_cache[key] = engine
    return engine


def get_sessionmaker() -> sessionmaker:
    key = str(db_path())
    factory = _session_cache.get(key)
    if factory is None:
        factory = sessionmaker(bind=get_engine(), expire_on_commit=False, class_=Session)
        _session_cache[key] = factory
    return factory


def get_db():
    """FastAPI 依赖：每请求一个会话。"""
    db = get_sessionmaker()()
    try:
        yield db
    finally:
        db.close()
