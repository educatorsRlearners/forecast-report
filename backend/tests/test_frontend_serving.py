"""The built React app is served from the same origin, with deep links."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def client(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>spa</title>")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    return TestClient(create_app(frontend_dir=tmp_path))


def test_root_returns_index_html(client):
    res = client.get("/")
    assert res.status_code == 200
    assert "<title>spa</title>" in res.text


@pytest.mark.parametrize("path", ["/app", "/app/student", "/app/instructor", "/app/deep/link/here"])
def test_client_routes_return_index_html(client, path):
    res = client.get(path)
    assert res.status_code == 200
    assert "<title>spa</title>" in res.text


def test_api_routes_are_unaffected(client):
    res = client.get("/login/options")
    assert res.status_code == 200
    assert "classes" in res.json()
    assert client.get("/openapi.json").status_code == 200
    assert client.get("/docs").status_code == 200
    assert client.get("/me").status_code == 401


def test_built_assets_are_served(client):
    assert client.get("/assets/app.js").status_code == 200


def test_missing_static_file_is_404_not_index_html(client):
    res = client.get("/assets/nope.js")
    assert res.status_code == 404
    assert "<title>spa</title>" not in res.text


def test_no_frontend_dir_serves_no_page():
    assert TestClient(create_app(frontend_dir=None)).get("/").status_code == 404


def test_index_html_is_always_revalidated(client):
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/app/student").headers["cache-control"] == "no-cache"


def test_hashed_assets_are_cached_for_a_year(client):
    assert "immutable" in client.get("/assets/app.js").headers["cache-control"]
    assert "max-age=31536000" in client.get("/assets/app.js").headers["cache-control"]
