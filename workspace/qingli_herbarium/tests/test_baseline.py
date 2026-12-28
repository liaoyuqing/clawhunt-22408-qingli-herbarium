"""旧台基线（页码分页、整行覆盖、非幂等审批、固定 1280 图版）。"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.seed import content_digest, seed_database
from app.db import get_sessionmaker
from app.routes.specimens import PLATE_WIDTH
from sqlalchemy import func, select
from app.models import Specimen

R = {"X-Reviewer-Key": "ql-reviewer-demo"}
A = {"X-Reviewer-Key": "ql-assistant-demo"}


@pytest.fixture(scope="module")
def client():
    seed_database(reset=True)
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_auth(client):
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/specimens").status_code == 401
    me = client.get("/api/v1/me", headers=R)
    assert me.status_code == 200 and me.json()["role"] == "reviewer"


def test_page_based_list(client):
    first = client.get("/api/v1/specimens", headers=R)
    assert first.status_code == 200
    data = first.json()
    assert data["page"] == 0 and data["pageSize"] == 24 and data["total"] == 480
    assert len(data["items"]) == 24
    assert [item["accessionNo"] for item in data["items"]][:2] == ["QL-0001", "QL-0002"]
    second = client.get("/api/v1/specimens", params={"page": 1}, headers=R).json()
    assert second["page"] == 1
    assert set(item["id"] for item in first.json()["items"]).isdisjoint(item["id"] for item in second["items"])
    last = client.get("/api/v1/specimens", params={"page": 19}, headers=R).json()
    assert len(last["items"]) == 24 and last["items"][-1]["accessionNo"] == "QL-0480"
    empty = client.get("/api/v1/specimens", params={"page": 20}, headers=R).json()
    assert empty["items"] == [] and empty["total"] == 480


def test_filters(client):
    pending = client.get("/api/v1/specimens", params={"status": "pending", "page": 0}, headers=R).json()
    assert pending["total"] == 300 and all(item["status"] == "pending" for item in pending["items"])
    oak = client.get("/api/v1/specimens", params={"family": "壳斗科", "page": 0}, headers=R).json()
    assert oak["total"] == 60 and all(item["family"] == "壳斗科" for item in oak["items"])
    collector = client.get("/api/v1/specimens", params={"collector": "沈知遥", "page": 0}, headers=R).json()
    assert collector["total"] == 20 and all("沈知遥" in item["collector"] for item in collector["items"])


def test_detail_and_not_found(client):
    detail = client.get("/api/v1/specimens/1", headers=R)
    assert detail.status_code == 200
    body = detail.json()
    assert body["accessionNo"] == "QL-0001" and body["status"] == "pending"
    for key in ("family", "genus", "species", "collector", "locality", "collectionDate"):
        assert key in body
    assert client.get("/api/v1/specimens/999999", headers=R).status_code == 404


def test_assistant_is_read_only(client):
    specimen = client.get("/api/v1/specimens/2", headers=R).json()
    fields = {key: specimen[key] for key in ("family", "genus", "species", "collector", "locality")}
    assert client.put("/api/v1/specimens/2/draft", json=fields, headers=A).status_code == 403
    assert client.post("/api/v1/specimens/2/approve", json={}, headers=A).status_code == 403


def test_draft_overwrites_and_approve(client):
    specimen = client.get("/api/v1/specimens/2", headers=R).json()
    fields = {key: specimen[key] for key in ("family", "genus", "species", "collector", "locality")}
    fields["species"] = "baseline-species"
    saved = client.put("/api/v1/specimens/2/draft", json=fields, headers=R)
    assert saved.status_code == 200
    assert saved.json()["species"] == "baseline-species"
    assert saved.json()["status"] == "draft"
    assert saved.json()["version"] == specimen["version"] + 1

    approved = client.post("/api/v1/specimens/2/approve", json={"note": "旧审批"}, headers=R)
    assert approved.status_code == 200
    receipt = approved.json()
    assert receipt["status"] == "approved"
    assert client.get("/api/v1/specimens/2", headers=R).json()["status"] == "approved"


def test_image_is_fixed_1280(client):
    response = client.get("/api/v1/specimens/3/image")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/svg+xml")
    assert f'width="{PLATE_WIDTH}"' in response.text and 'height="960"' in response.text
    asked_320 = client.get("/api/v1/specimens/3/image", params={"w": 320})
    assert f'width="{PLATE_WIDTH}"' in asked_320.text, "旧台忽略 w 参数，始终返回 1280 图版"


def test_old_context_route_is_absent(client):
    assert client.get("/api/v1/me/context", headers=R).status_code == 404
    assert client.get("/api/v1/specimens", params={"cursor": "x"}, headers=R).json().get("nextCursor") is None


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
    assert count == 480
    assert first == second
