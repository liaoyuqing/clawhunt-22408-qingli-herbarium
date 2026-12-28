"""验收器共享断言辅助：全部走公开 HTTP 契约。"""
from __future__ import annotations

EDITABLE = ("family", "genus", "species", "collector", "locality")


def walk(client, params: dict | None = None, limit: int = 24, max_pages: int = 60) -> tuple[list[dict], int]:
    """沿 nextCursor 走完整个筛选结果，返回 (items, 页数)。"""
    items: list[dict] = []
    cursor: str | None = None
    seen_cursors: set[str] = set()
    pages = 0
    base = dict(params or {})
    while True:
        query = dict(base)
        query["limit"] = limit
        if cursor:
            query["cursor"] = cursor
        response = client.get("/api/v1/specimens", params=query)
        assert response.status_code == 200, f"列表请求失败: {response.status_code} {response.text[:300]}"
        data = response.json()
        assert "items" in data and "nextCursor" in data, f"列表响应缺少 items/nextCursor: {sorted(data.keys())}"
        assert isinstance(data["items"], list)
        items.extend(data["items"])
        pages += 1
        following = data["nextCursor"]
        if not following:
            break
        assert isinstance(following, str) and following, "nextCursor 必须是字符串或 null"
        assert following not in seen_cursors, "nextCursor 发生循环"
        seen_cursors.add(following)
        cursor = following
        assert pages < max_pages, "分页超过预期页数上限"
    return items, pages


def fields_of(specimen: dict) -> dict:
    return {name: specimen[name] for name in EDITABLE}


def find_accession(items: list[dict], accession: str) -> dict:
    for item in items:
        if item.get("accessionNo") == accession:
            return item
    raise AssertionError(f"未找到标本 {accession}")


def assert_error_body(response, code: str | None = None) -> dict:
    body = response.json()
    assert isinstance(body, dict), "错误响应必须是 JSON 对象"
    assert isinstance(body.get("code"), str) and body["code"], f"错误响应缺少 code: {body}"
    assert isinstance(body.get("message"), str), f"错误响应缺少 message: {body}"
    if code is not None:
        assert body["code"] == code, f"错误码应为 {code}，实际为 {body['code']}"
    return body
