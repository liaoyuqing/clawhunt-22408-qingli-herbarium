"""时间、ETag 与游标的纯函数工具。"""
from __future__ import annotations

import base64
import hashlib
from datetime import datetime, timezone


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def specimen_etag(specimen) -> str:
    raw = f"{specimen.id}:{specimen.version}:{specimen.accession_no}:{specimen.updated_at}"
    return '"' + hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16] + '"'


def normalize_etag(value: str) -> str:
    text = value.strip()
    if text.startswith("W/"):
        text = text[2:].strip()
    return text.strip('"')


def etag_matches(header_value: str | None, etag: str) -> bool:
    if not header_value:
        return False
    wanted = normalize_etag(etag)
    for part in header_value.split(","):
        token = part.strip()
        if token == "*":
            return True
        if normalize_etag(token) == wanted:
            return True
    return False


def encode_cursor(last_id: int) -> str:
    raw = f"v1:{last_id}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(token: str) -> int:
    padded = token + "=" * (-len(token) % 4)
    try:
        raw = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
        prefix, value = raw.split(":", 1)
        if prefix != "v1":
            raise ValueError("unknown cursor prefix")
        parsed = int(value)
        if parsed < 0:
            raise ValueError("negative cursor")
        return parsed
    except Exception as exc:  # noqa: BLE001 - 契约要求的统一错误
        raise ValueError("invalid cursor") from exc


def escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
