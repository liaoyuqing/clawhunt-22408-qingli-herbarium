"""参考解基线：游标、ETag 草稿、幂等审批、图版选档与跨设备上下文。"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db import get_sessionmaker
from app.main import app
from app.models import Specimen
from app.seed import content_digest, seed_database

R = {"X-Reviewer-Key": "ql-reviewer-demo"}
A = {"X-Reviewer-Key": "ql-assistant-demo"}
FIELDS = ("family", "genus", "species", "collector", "locality")


def fields_of(specimen: dict) -> dict:
    return {name: specimen[name] for name in FIELDS}


@pytest.fixture(scope="module")
def client():
    seed_database(reset=True)
    with TestClient(app) as test_client:
        yield test_client


def walk(client, params=None):
    items = []
    cursor = None
    pages = 0
    while True:
        query = dict(params or {})
        query["limit"] = 24
        if cursor:
            query["cursor"] = cursor
        response = client.get("/api/v1/specimens", params=query, headers=R)
        assert response.status_code == 200
        data = response.json()
        items.extend(data["items"])
        pages += 1
        cursor = data["nextCursor"]
        if not cursor:
            return items, pages


def test_health_and_auth(client):
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/specimens").status_code == 401
    assert client.get("/api/v1/me", headers=R).json()["role"] == "reviewer"


def test_cursor_pages_all_480(client):
    first = client.get("/api/v1/specimens", headers=R).json()
    assert len(first["items"]) == 24 and first["nextCursor"]
    items, pages = walk(client)
    assert len(items) == 480 and pages == 20
    assert items[0]["accessionNo"] == "QL-0001" and items[-1]["accessionNo"] == "QL-0480"
    assert len({item["id"] for item in items}) == 480


def test_filters_and_combinations(client):
    pending, _ = walk(client, {"status": "pending"})
    draft, _ = walk(client, {"status": "draft"})
    approved, _ = walk(client, {"status": "approved"})
    assert (len(pending), len(draft), len(approved)) == (300, 120, 60)
    oak, _ = walk(client, {"family": "壳斗科"})
    assert len(oak) == 60 and all(item["family"] == "壳斗科" for item in oak)
    pending_oak, _ = walk(client, {"status": "pending", "family": "壳斗科"})
    assert len(pending_oak) == 36 and all(item["status"] == "pending" and item["family"] == "壳斗科" for item in pending_oak)
    collector, _ = walk(client, {"collector": "沈知遥"})
    assert len(collector) == 20 and all("沈知遥" in item["collector"] for item in collector)


def test_detail_etag_and_304(client):
    first = client.get("/api/v1/specimens/1", headers=R)
    etag = first.headers.get("ETag")
    assert etag and etag.startswith('"')
    assert client.get("/api/v1/specimens/1", headers={**R, "If-None-Match": etag}).status_code == 304
    assert client.get("/api/v1/specimens/999999", headers=R).status_code == 404


def test_assistant_read_only(client):
    specimen = client.get("/api/v1/specimens/2", headers=R).json()
    etag = client.get("/api/v1/specimens/2", headers=R).headers["ETag"]
    assert client.put("/api/v1/specimens/2/draft", json=fields_of(specimen), headers={**A, "If-Match": etag}).status_code == 403
    assert client.post("/api/v1/specimens/2/approve", json={"commandId": "assistant-1"}, headers=A).status_code == 403


def test_versioned_draft_and_conflict(client):
    before = client.get("/api/v1/specimens/3", headers=R)
    specimen = before.json()
    etag = before.headers["ETag"]
    base = fields_of(specimen)
    assert client.put("/api/v1/specimens/3/draft", json=base, headers=R).status_code == 428

    changed = dict(base, species="baseline-new")
    saved = client.put("/api/v1/specimens/3/draft", json=changed, headers={**R, "If-Match": etag})
    assert saved.status_code == 200 and saved.json()["species"] == "baseline-new"
    new_etag = saved.headers["ETag"]
    assert new_etag != etag

    conflict = client.put("/api/v1/specimens/3/draft", json=dict(base, collector="另一设备"), headers={**R, "If-Match": etag})
    assert conflict.status_code == 409 and conflict.json()["code"] == "DRAFT_CONFLICT"
    body = conflict.json()
    assert body["latest"]["species"] == "baseline-new" and "collector" in body["conflictFields"]


def test_approve_is_idempotent(client):
    specimen = client.get("/api/v1/specimens/4", headers=R).json()
    payload = {"commandId": "baseline-approve-4", "note": "基线审批"}
    first = client.post("/api/v1/specimens/4/approve", json=payload, headers=R)
    assert first.status_code == 200
    receipt = first.json()
    assert receipt["version"] == specimen["version"] + 1
    replay = client.post("/api/v1/specimens/4/approve", json=payload, headers=R)
    assert replay.status_code == 200 and replay.json() == receipt
    changed = client.post("/api/v1/specimens/4/approve", json={"commandId": "baseline-approve-4", "note": "改备注"}, headers=R)
    assert changed.status_code == 409
    another = client.post("/api/v1/specimens/4/approve", json={"commandId": "baseline-approve-4b"}, headers=R)
    assert another.status_code == 409


def test_image_width_buckets(client):
    for width in (320, 640, 1280):
        response = client.get("/api/v1/specimens/5/image", params={"w": width})
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("image/svg+xml")
        assert f'width="{width}"' in response.text and f'height="{width * 3 // 4}"' in response.text
        again = client.get("/api/v1/specimens/5/image", params={"w": width})
        assert again.content == response.content
    assert client.get("/api/v1/specimens/5/image", params={"w": 500}).status_code == 400
    assert client.get("/api/v1/specimens/5/image").status_code == 400


def test_context_roundtrip_and_isolation(client):
    assert client.get("/api/v1/me/context", headers=R).json()["lastSpecimenId"] is None
    desired = {"lastSpecimenId": 7, "filters": {"status": "draft", "family": "壳斗科", "collector": "沈"}}
    assert client.put("/api/v1/me/context", json=desired, headers=R).status_code == 200
    saved = client.get("/api/v1/me/context", headers=R).json()
    assert saved["lastSpecimenId"] == 7 and saved["filters"]["family"] == "壳斗科"
    assert client.get("/api/v1/me/context", headers=A).json()["lastSpecimenId"] is None
    assert client.put("/api/v1/me/context", json={"lastSpecimenId": 999999, "filters": {}}, headers=R).status_code == 422


def test_seed_deterministic(client):
    seed_database(reset=True)
    db = get_sessionmaker()()
    first = content_digest(db)
    count = db.scalar(select(func.count()).select_from(Specimen))
    db.close()
    seed_database(reset=True)
    db = get_sessionmaker()()
    second = content_digest(db)
    db.close()
    assert count == 480 and first == second
