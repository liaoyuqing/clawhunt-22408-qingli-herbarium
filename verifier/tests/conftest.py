"""验收器 pytest 夹具：只通过 HTTP 与公开环境变量工作，不导入被测工程代码。"""
from __future__ import annotations

import os

import httpx
import pytest


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise pytest.UsageError(f"缺少环境变量 {name}；请通过 verifier/run.mjs 启动整套验收")
    return value


@pytest.fixture(scope="session")
def api_url() -> str:
    return _env("QL_API_URL").rstrip("/")


@pytest.fixture(scope="session")
def reviewer_key() -> str:
    return _env("QL_REVIEWER_KEY")


@pytest.fixture(scope="session")
def assistant_key() -> str:
    return _env("QL_ASSISTANT_KEY")


def _make_client(url: str, key: str | None) -> httpx.Client:
    headers = {"X-Reviewer-Key": key} if key else {}
    return httpx.Client(base_url=url, timeout=25.0, headers=headers)


@pytest.fixture(scope="session")
def anon(api_url):
    client = _make_client(api_url, None)
    yield client
    client.close()


@pytest.fixture(scope="session")
def rev(api_url, reviewer_key):
    client = _make_client(api_url, reviewer_key)
    yield client
    client.close()


@pytest.fixture(scope="session")
def ass(api_url, assistant_key):
    client = _make_client(api_url, assistant_key)
    yield client
    client.close()
