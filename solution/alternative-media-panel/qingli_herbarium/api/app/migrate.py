"""最小 SQL 迁移器：按文件名顺序执行 migrations/*.sql，记录到 schema_migrations。"""
from __future__ import annotations

from pathlib import Path

from .util import now_iso

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def _statements(sql: str) -> list[str]:
    lines = []
    for line in sql.splitlines():
        stripped = line.strip()
        if stripped.startswith("--"):
            continue
        lines.append(line)
    joined = "\n".join(lines)
    return [part.strip() for part in joined.split(";") if part.strip()]


def apply_migrations(engine) -> list[str]:
    applied: list[str] = []
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)"
        )
        done = {row[0] for row in conn.exec_driver_sql("SELECT version FROM schema_migrations")}
        for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
            if path.name in done:
                continue
            for statement in _statements(path.read_text(encoding="utf-8")):
                conn.exec_driver_sql(statement)
            conn.exec_driver_sql(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", (path.name, now_iso())
            )
            applied.append(path.name)
    return applied
