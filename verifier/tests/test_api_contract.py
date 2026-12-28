"""隐藏种子 + 契约验收：黑盒验证 AC1/AC3/AC4 的 HTTP 行为。"""
from __future__ import annotations

from support import EDITABLE, assert_error_body, fields_of, find_accession, walk


def test_health_and_auth(anon, rev):
    health = anon.get("/api/v1/health")
    assert health.status_code == 200 and health.json().get("status") == "ok"

    missing = anon.get("/api/v1/specimens")
    assert missing.status_code == 401, "缺少身份头必须返回 401"
    assert_error_body(missing)

    wrong = anon.get("/api/v1/specimens", headers={"X-Reviewer-Key": "definitely-not-valid"})
    assert wrong.status_code == 401
    assert_error_body(wrong)

    detail_anon = anon.get("/api/v1/specimens/1")
    assert detail_anon.status_code == 401

    me = rev.get("/api/v1/me")
    assert me.status_code == 200 and me.json().get("role") == "reviewer"


def test_assistant_is_read_only(ass):
    me = ass.get("/api/v1/me")
    assert me.status_code == 200 and me.json().get("role") == "assistant"
    listing = ass.get("/api/v1/specimens")
    assert listing.status_code == 200
    specimen = listing.json()["items"][0]
    draft = ass.put(f"/api/v1/specimens/{specimen['id']}/draft", json=fields_of(specimen))
    assert draft.status_code in (401, 403), "只读身份不能暂存草稿"
    assert draft.status_code == 403
    assert_error_body(draft)
    approve = ass.post(f"/api/v1/specimens/{specimen['id']}/approve", json={"commandId": "assistant-cmd-1"})
    assert approve.status_code == 403
    assert_error_body(approve)


def test_hidden_seed_cursor_walk(rev):
    first = rev.get("/api/v1/specimens")
    assert first.status_code == 200
    page = first.json()
    assert len(page["items"]) == 24, "默认每页必须为 24 条"
    assert isinstance(page.get("nextCursor"), str) and page["nextCursor"], "还有后续数据时 nextCursor 不能为空"
    assert [item["id"] for item in page["items"]] == sorted(item["id"] for item in page["items"])

    items, pages = walk(rev)
    assert len(items) == 61, f"隐藏种子应为 61 条，实际 {len(items)}"
    assert pages == 3, f"61 条按每页 24 条应分 3 页，实际 {pages}"
    ids = [item["id"] for item in items]
    assert len(set(ids)) == 61, "游标翻页出现重复条目"
    assert ids == sorted(ids), "列表顺序必须稳定按 id 升序"
    assert all(item["accessionNo"].startswith("HQL-") for item in items), "未读到隐藏种子数据"
    assert items[0]["accessionNo"] == "HQL-001" and items[-1]["accessionNo"] == "HQL-061"
    assert max(len(item["locality"]) for item in items) > 200, "超长采集地必须完整返回"


def test_list_limit_bounds(rev):
    ten = rev.get("/api/v1/specimens", params={"limit": 10})
    assert ten.status_code == 200 and len(ten.json()["items"]) == 10
    for bad in (0, 25, 100):
        response = rev.get("/api/v1/specimens", params={"limit": bad})
        assert response.status_code in (400, 422), f"limit={bad} 应被拒绝"
        assert_error_body(response)
    not_int = rev.get("/api/v1/specimens", params={"limit": "abc"})
    assert not_int.status_code == 422 and assert_error_body(not_int)

    default = rev.get("/api/v1/specimens").json()
    explicit = rev.get("/api/v1/specimens", params={"limit": 24, "cursor": default["nextCursor"]}).json()
    following = rev.get("/api/v1/specimens", params={"cursor": default["nextCursor"]}).json()
    assert [item["id"] for item in explicit["items"]] == [item["id"] for item in following["items"]]


def test_list_invalid_cursor(rev):
    response = rev.get("/api/v1/specimens", params={"cursor": "not-a-valid-cursor"})
    assert response.status_code in (400, 422)
    assert_error_body(response)
    response = rev.get("/api/v1/specimens", params={"cursor": "!!!"})
    assert response.status_code in (400, 422)


def test_list_filters_hidden_seed(rev):
    pending, _ = walk(rev, {"status": "pending"})
    assert len(pending) == 30 and all(item["status"] == "pending" for item in pending)
    draft, _ = walk(rev, {"status": "draft"})
    assert len(draft) == 20 and all(item["status"] == "draft" for item in draft)
    approved, _ = walk(rev, {"status": "approved"})
    assert len(approved) == 11 and all(item["status"] == "approved" for item in approved)

    birch, _ = walk(rev, {"family": "桦木科"})
    assert len(birch) == 21 and all(item["family"] == "桦木科" for item in birch)
    combo, _ = walk(rev, {"status": "pending", "family": "桦木科"})
    assert len(combo) == 10 and all(item["status"] == "pending" and item["family"] == "桦木科" for item in combo)

    long_collector = walk(rev, {"collector": "联合调查队"})[0]
    assert len(long_collector) == 3 and all("联合调查队" in item["collector"] for item in long_collector)
    ordinary = walk(rev, {"collector": "验收采集人"})[0]
    assert len(ordinary) == 58 and all("验收采集人" in item["collector"] for item in ordinary)
    cross = walk(rev, {"collector": "验收采集人甲", "status": "approved"})[0]
    assert len(cross) == 4 and all(item["status"] == "approved" and "验收采集人甲" in item["collector"] for item in cross)

    bad_status = rev.get("/api/v1/specimens", params={"status": "unknown"})
    assert bad_status.status_code in (400, 422)
    assert_error_body(bad_status)


def test_detail_etag_and_conditional_get(rev):
    first = rev.get("/api/v1/specimens/1")
    assert first.status_code == 200
    etag = first.headers.get("ETag")
    assert etag and etag.startswith('"') and etag.endswith('"'), "详情必须返回带引号的 ETag 响应头"
    specimen = first.json()
    assert specimen["accessionNo"] == "HQL-001" and specimen["status"] == "pending"
    for key in ("id", "accessionNo", "family", "genus", "species", "collector", "locality", "collectionDate", "status", "version", "updatedAt", "updatedBy"):
        assert key in specimen, f"详情缺少字段 {key}"

    again = rev.get("/api/v1/specimens/1")
    assert again.headers.get("ETag") == etag, "同一版本 ETag 必须稳定"
    not_modified = rev.get("/api/v1/specimens/1", headers={"If-None-Match": etag})
    assert not_modified.status_code == 304, "If-None-Match 命中时应返回 304"

    missing = rev.get("/api/v1/specimens/999999")
    assert missing.status_code == 404
    assert_error_body(missing)


def test_draft_requires_if_match(rev):
    before = rev.get("/api/v1/specimens/1")
    specimen = before.json()
    changed = dict(fields_of(specimen), species="needs-precondition")
    missing = rev.put("/api/v1/specimens/1/draft", json=changed)
    assert missing.status_code in (400, 428), "缺少 If-Match 必须拒绝整条写入"
    assert_error_body(missing)
    after = rev.get("/api/v1/specimens/1").json()
    assert fields_of(after) == fields_of(specimen) and after["version"] == specimen["version"]


def test_draft_stale_conflict_reports_latest(rev):
    first = rev.get("/api/v1/specimens/2")
    specimen = first.json()
    etag = first.headers["ETag"]
    base = fields_of(specimen)

    device_b = dict(base, collector="验收采集人乙·乙设备")
    saved = rev.put("/api/v1/specimens/2/draft", json=device_b, headers={"If-Match": etag})
    assert saved.status_code == 200
    etag_after_b = saved.headers.get("ETag")
    assert etag_after_b and etag_after_b != etag, "写入后必须产生新的 ETag"

    device_a = dict(base, species="stale-device-species")
    conflict = rev.put("/api/v1/specimens/2/draft", json=device_a, headers={"If-Match": etag})
    assert conflict.status_code == 409, "过期 If-Match 必须返回 409"
    body = assert_error_body(conflict, "DRAFT_CONFLICT")
    latest = body.get("latest")
    assert isinstance(latest, dict), "409 必须附带 latest 最新值"
    assert latest["collector"] == "验收采集人乙·乙设备", "latest 必须包含另一设备的最新值"
    assert latest["species"] == base["species"]
    assert isinstance(body.get("conflictFields"), list) and body["conflictFields"], "409 必须给出非空 conflictFields"
    assert "species" in body["conflictFields"] and "collector" in body["conflictFields"]

    after = rev.get("/api/v1/specimens/2").json()
    assert after["collector"] == "验收采集人乙·乙设备", "冲突请求不得覆盖最新写入"
    assert after["species"] == base["species"]
    assert after["version"] == specimen["version"] + 1, "冲突请求不得增加版本号"


def test_draft_valid_write_persists_all_fields(rev):
    first = rev.get("/api/v1/specimens/3")
    specimen = first.json()
    etag = first.headers["ETag"]
    payload = {
        "family": "验收科",
        "genus": "Verificagenus",
        "species": "verified",
        "collector": "验收采集人甲·修订",
        "locality": "验收样地·新采集地，含逗号、空格与 latin text",
    }
    saved = rev.put("/api/v1/specimens/3/draft", json=payload, headers={"If-Match": etag})
    assert saved.status_code == 200
    body = saved.json()
    for name in EDITABLE:
        assert body[name] == payload[name], f"字段 {name} 未写入"
    assert body["status"] == "draft"
    assert body["version"] == specimen["version"] + 1
    new_etag = saved.headers.get("ETag")
    assert new_etag and new_etag != etag

    detail = rev.get("/api/v1/specimens/3")
    assert detail.headers.get("ETag") == new_etag
    for name in EDITABLE:
        assert detail.json()[name] == payload[name]

    again = dict(payload, species="verified-twice")
    second = rev.put("/api/v1/specimens/3/draft", json=again, headers={"If-Match": new_etag})
    assert second.status_code == 200 and second.json()["version"] == specimen["version"] + 2


def test_draft_validation_rejects_bad_payload(rev):
    first = rev.get("/api/v1/specimens/4")
    specimen = first.json()
    etag = first.headers["ETag"]
    base = fields_of(specimen)
    bad_payloads = [
        dict(base, species="   "),
        dict(base, family=""),
        dict(base, locality="长" * 1001),
        dict(base, collector="人" * 81),
    ]
    for payload in bad_payloads:
        response = rev.put("/api/v1/specimens/4/draft", json=payload, headers={"If-Match": etag})
        assert response.status_code == 422, f"非法草稿应返回 422: {response.status_code} {response.text[:200]}"
        assert_error_body(response, "VALIDATION_ERROR")
    after = rev.get("/api/v1/specimens/4").json()
    assert fields_of(after) == base and after["version"] == specimen["version"]


def test_draft_on_approved_record_is_rejected(rev):
    first = rev.get("/api/v1/specimens/51")
    specimen = first.json()
    assert specimen["status"] == "approved"
    etag = first.headers["ETag"]
    response = rev.put("/api/v1/specimens/51/draft", json=fields_of(specimen), headers={"If-Match": etag})
    assert response.status_code == 409, "已通过审核的标本不能再暂存"
    assert_error_body(response)
    assert rev.get("/api/v1/specimens/51").json()["version"] == specimen["version"]


def test_approve_replay_returns_first_receipt(rev):
    before = rev.get("/api/v1/specimens/5").json()
    payload = {"commandId": "hidden-approve-5", "note": "验收通过"}
    first = rev.post("/api/v1/specimens/5/approve", json=payload)
    assert first.status_code in (200, 201), f"首次审批应成功: {first.status_code} {first.text[:200]}"
    receipt = first.json()
    assert receipt.get("status") == "approved" and receipt.get("specimenId") == 5
    assert receipt.get("commandId") == "hidden-approve-5"
    assert receipt.get("version") == before["version"] + 1
    assert receipt.get("approvedAt") and receipt.get("approvedBy")

    replay = rev.post("/api/v1/specimens/5/approve", json=payload)
    assert replay.status_code in (200, 201)
    assert replay.json() == receipt, "同令同体重放必须返回完全一致的首次回执"

    detail = rev.get("/api/v1/specimens/5").json()
    assert detail["status"] == "approved"
    assert detail["version"] == receipt["version"], "重放不得再次增加版本号"
    assert detail["approvedAt"] == receipt["approvedAt"]

    later = rev.post("/api/v1/specimens/5/approve", json=payload)
    assert later.json() == receipt, "稍后重放仍必须返回首次回执"


def test_approve_same_command_id_different_body_conflicts(rev):
    first = rev.post("/api/v1/specimens/6/approve", json={"commandId": "hidden-approve-6", "note": "第一次"})
    assert first.status_code in (200, 201)
    receipt = first.json()

    changed = rev.post("/api/v1/specimens/6/approve", json={"commandId": "hidden-approve-6", "note": "不同备注"})
    assert changed.status_code == 409, "同一 commandId 携带不同请求体必须拒绝"
    assert_error_body(changed)

    another = rev.post("/api/v1/specimens/6/approve", json={"commandId": "hidden-approve-6-new"})
    assert another.status_code == 409, "已通过的标本使用新 commandId 必须拒绝"
    assert_error_body(another)

    detail = rev.get("/api/v1/specimens/6").json()
    assert detail["version"] == receipt["version"] and detail["approvedAt"] == receipt["approvedAt"]


def test_approve_requires_command_id_and_draft_content(rev):
    missing = rev.post("/api/v1/specimens/7/approve", json={})
    assert missing.status_code in (400, 422)
    assert_error_body(missing)
    blank = rev.post("/api/v1/specimens/7/approve", json={"commandId": "   "})
    assert blank.status_code in (400, 422)
    assert rev.get("/api/v1/specimens/7").json()["status"] == "pending"

    first = rev.get("/api/v1/specimens/8")
    specimen = first.json()
    etag = first.headers["ETag"]
    payload = dict(fields_of(specimen), species="approved-after-draft")
    draft = rev.put("/api/v1/specimens/8/draft", json=payload, headers={"If-Match": etag})
    assert draft.status_code == 200
    draft_version = draft.json()["version"]
    approve = rev.post("/api/v1/specimens/8/approve", json={"commandId": "hidden-approve-8"})
    assert approve.status_code in (200, 201)
    assert approve.json()["version"] == draft_version + 1
    detail = rev.get("/api/v1/specimens/8").json()
    assert detail["status"] == "approved" and detail["species"] == "approved-after-draft"


def test_image_widths_are_deterministic_svg(anon):
    bodies: dict[int, bytes] = {}
    for width in (320, 640, 1280):
        response = anon.get("/api/v1/specimens/10/image", params={"w": width})
        assert response.status_code == 200, f"图版 w={width} 应匿名可读"
        assert response.headers.get("content-type", "").startswith("image/svg+xml")
        text = response.text
        lowered = text.lower()
        assert "<svg" in lowered and "viewbox" in lowered
        assert f'width="{width}"' in text and f'height="{width * 3 // 4}"' in text, "SVG 宽高必须与请求档位一致"
        assert "<script" not in lowered, "SVG 不得含脚本"
        assert "<image" not in lowered and "href=" not in lowered, "SVG 不得引用外部资源"
        again = anon.get("/api/v1/specimens/10/image", params={"w": width})
        assert again.status_code == 200 and again.content == response.content, "同一标本同一宽度必须逐字节确定"
        bodies[width] = response.content
    assert len(set(bodies.values())) == 3, "三个档位的 SVG 必须互不相同"

    for params in ({"w": 500}, {"w": 9999}, {}):
        response = anon.get("/api/v1/specimens/10/image", params=params)
        assert response.status_code in (400, 422), f"非法图版宽度必须拒绝: {params}"
        assert_error_body(response)
    missing = anon.get("/api/v1/specimens/999999/image", params={"w": 320})
    assert missing.status_code == 404


def test_context_roundtrip_and_user_isolation(rev, ass):
    fresh = rev.get("/api/v1/me/context")
    assert fresh.status_code == 200
    data = fresh.json()
    assert data.get("lastSpecimenId") is None
    assert isinstance(data.get("filters"), dict)

    desired = {"lastSpecimenId": 12, "filters": {"status": "pending", "family": "松科", "collector": "验收采集人"}}
    saved = rev.put("/api/v1/me/context", json=desired)
    assert saved.status_code == 200
    body = saved.json()
    assert body.get("lastSpecimenId") == 12
    assert body.get("filters", {}).get("status") == "pending"
    assert body.get("filters", {}).get("family") == "松科"
    assert body.get("filters", {}).get("collector") == "验收采集人"

    reread = rev.get("/api/v1/me/context").json()
    assert reread.get("lastSpecimenId") == 12 and reread.get("filters", {}).get("family") == "松科"

    other = ass.get("/api/v1/me/context").json()
    assert other.get("lastSpecimenId") is None, "上下文必须按身份隔离"
    ass_saved = ass.put("/api/v1/me/context", json={"lastSpecimenId": 1, "filters": {"status": None, "family": None, "collector": None}})
    assert ass_saved.status_code == 200
    still = rev.get("/api/v1/me/context").json()
    assert still.get("lastSpecimenId") == 12, "另一身份的写入不得覆盖本人上下文"

    cleared = rev.put("/api/v1/me/context", json={"lastSpecimenId": None, "filters": {"status": None, "family": None, "collector": None}})
    assert cleared.status_code == 200 and cleared.json().get("lastSpecimenId") is None

    unknown = rev.put("/api/v1/me/context", json={"lastSpecimenId": 999999, "filters": {}})
    assert unknown.status_code in (400, 422), "上下文指向不存在的标本必须拒绝"
    assert_error_body(unknown)


def test_error_envelope_for_unknown_route_and_invalid_json(rev):
    missing = rev.get("/api/v1/no-such-route")
    assert missing.status_code == 404
    assert_error_body(missing)
    malformed = rev.put(
        "/api/v1/specimens/1/draft",
        content=b"{not-json",
        headers={"Content-Type": "application/json", "If-Match": '"whatever"'},
    )
    assert malformed.status_code in (400, 422)
    assert_error_body(malformed)
