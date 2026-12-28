"""默认 480 条种子 + 旧功能回归：黑盒验证 AC3 回归与 R1 保留项。"""
from __future__ import annotations

from support import EDITABLE, assert_error_body, fields_of, walk


def test_default_seed_480_and_20_pages(rev):
    items, pages = walk(rev)
    assert len(items) == 480, f"默认种子应为 480 条，实际 {len(items)}"
    assert pages == 20, f"480 条按每页 24 条应分 20 页，实际 {pages}"
    ids = [item["id"] for item in items]
    assert ids == sorted(ids) and len(set(ids)) == 480
    assert items[0]["accessionNo"] == "QL-0001" and items[-1]["accessionNo"] == "QL-0480"
    assert all(len(item["accessionNo"]) == 7 for item in items)


def test_default_seed_status_family_collector_counts(rev):
    pending, _ = walk(rev, {"status": "pending"})
    draft, _ = walk(rev, {"status": "draft"})
    approved, _ = walk(rev, {"status": "approved"})
    assert (len(pending), len(draft), len(approved)) == (300, 120, 60), "种子状态分布应为 300/120/60"
    assert all(item["status"] == "pending" for item in pending)

    oak, _ = walk(rev, {"family": "壳斗科"})
    assert len(oak) == 60 and all(item["family"] == "壳斗科" for item in oak)
    pending_oak, _ = walk(rev, {"family": "壳斗科", "status": "pending"})
    assert len(pending_oak) == 36 and all(item["status"] == "pending" and item["family"] == "壳斗科" for item in pending_oak)

    collector, _ = walk(rev, {"collector": "沈知遥"})
    assert len(collector) == 20 and all("沈知遥" in item["collector"] for item in collector)
    none = walk(rev, {"collector": "不存在的采集人"})
    assert none[0] == [] and none[1] == 1


def test_default_seed_draft_save_and_approve(rev):
    first = rev.get("/api/v1/specimens/2")
    specimen = first.json()
    assert specimen["status"] == "pending"
    etag = first.headers["ETag"]
    payload = dict(fields_of(specimen), species="regression-species", locality="青栎岭回归样地 · 长采集地" + "细" * 120)
    saved = rev.put("/api/v1/specimens/2/draft", json=payload, headers={"If-Match": etag})
    assert saved.status_code == 200 and saved.json()["status"] == "draft"
    assert saved.json()["version"] == specimen["version"] + 1
    assert saved.json()["locality"] == payload["locality"]

    approve = rev.post("/api/v1/specimens/2/approve", json={"commandId": "regression-approve-2"})
    assert approve.status_code in (200, 201)
    receipt = approve.json()
    assert receipt["status"] == "approved"
    detail = rev.get("/api/v1/specimens/2").json()
    assert detail["status"] == "approved" and detail["species"] == "regression-species"
    assert detail["version"] == receipt["version"]


def test_default_seed_permissions_image_and_context(rev, ass):
    assert ass.get("/api/v1/specimens").status_code == 200
    specimen = rev.get("/api/v1/specimens/9").json()
    forbidden = ass.put("/api/v1/specimens/9/draft", json=fields_of(specimen), headers={"If-Match": rev.get("/api/v1/specimens/9").headers["ETag"]})
    assert forbidden.status_code == 403
    assert_error_body(forbidden)

    for width in (320, 640, 1280):
        image = rev.get("/api/v1/specimens/9/image", params={"w": width})
        assert image.status_code == 200 and f'width="{width}"' in image.text

    context = {"lastSpecimenId": 9, "filters": {"status": "pending", "family": "壳斗科", "collector": "沈"}}
    saved = rev.put("/api/v1/me/context", json=context)
    assert saved.status_code == 200 and saved.json().get("lastSpecimenId") == 9
    assert rev.get("/api/v1/me/context").json().get("lastSpecimenId") == 9


def test_regression_cursor_stable_after_approve(rev):
    first = rev.get("/api/v1/specimens", params={"status": "pending", "limit": 24})
    assert first.status_code == 200
    page1 = first.json()
    cursor = page1["nextCursor"]
    assert cursor

    second = rev.get("/api/v1/specimens", params={"status": "pending", "limit": 24, "cursor": cursor}).json()
    assert len(second["items"]) == 24
    page1_ids = {item["id"] for item in page1["items"]}
    assert not (page1_ids & {item["id"] for item in second["items"]}), "相邻两页不得重复"

    before_remaining, _ = walk(rev, {"status": "pending"})
    before_count = len(before_remaining)

    target = second["items"][5]
    approved = rev.post(f"/api/v1/specimens/{target['id']}/approve", json={"commandId": "regression-stability-1"})
    assert approved.status_code in (200, 201)

    again = rev.get("/api/v1/specimens", params={"status": "pending", "limit": 24, "cursor": cursor}).json()
    again_ids = [item["id"] for item in again["items"]]
    assert target["id"] not in again_ids, "已送审的标本不应继续出现在待审筛选里"
    assert not (page1_ids & set(again_ids)), "翻页期间发生状态变化，前一页条目不得重复出现"
    assert all(item["status"] == "pending" for item in again["items"])
    assert again_ids == sorted(again_ids)

    remaining, _ = walk(rev, {"status": "pending"})
    remaining_ids = [item["id"] for item in remaining]
    assert len(remaining_ids) == before_count - 1, "仅应有一条标本离开待审集合"
    assert len(set(remaining_ids)) == before_count - 1
    assert target["id"] not in remaining_ids
