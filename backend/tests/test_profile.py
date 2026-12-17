"""Tests for demo-authenticated student profile endpoints."""
from fastapi.testclient import TestClient
import pytest

from app.demo_sessions import DemoSessions
from app.main import app


@pytest.fixture()
def client():
    app.state.demo_sessions = DemoSessions()
    with TestClient(app) as c:
        yield c
    app.state.demo_sessions.clear()


def _start_demo_session(client: TestClient) -> dict:
    res = client.post(
        "/api/demo/session",
        headers={"Origin": "http://localhost:3000", "X-Attendly-Demo": "start"},
    )
    assert res.status_code == 200
    return res.json()


def test_profile_routes_require_authentication(client):
    for path in ("/api/profile", "/api/profile/discipline", "/api/profile/courses"):
        res = client.get(path)
        assert res.status_code == 401


def test_profile_routes_reject_arbitrary_student_id_params(client):
    _start_demo_session(client)
    for path in ("/api/profile", "/api/profile/discipline", "/api/profile/courses"):
        res = client.get(f"{path}?studentId=2400099999")
        assert res.status_code == 400


def test_authenticated_profile_overview_and_discipline_contracts(client):
    _start_demo_session(client)

    ov = client.get("/api/profile")
    assert ov.status_code == 200
    assert ov.headers.get("cache-control") == "no-store"
    body = ov.json()
    assert body["profile"]["universityId"] == "DEMO"
    assert set(body["profile"].keys()) == {
        "photoUrl",
        "fullName",
        "universityId",
        "email",
        "dateOfBirth",
        "admissionDate",
    }

    disc = client.get("/api/profile/discipline")
    assert disc.status_code == 200
    disc_body = disc.json()
    assert disc_body["confirmedNoRecords"] is True
    assert disc_body["records"] == []


def test_authenticated_profile_courses_filtering_grouping_and_pagination(client):
    _start_demo_session(client)

    default_res = client.get("/api/profile/courses?pageSize=3")
    assert default_res.status_code == 200
    default_body = default_res.json()
    assert default_body["page"] == 1
    assert default_body["totalPages"] >= 2
    assert len(default_body["groups"]) == 3
    assert set(default_body["stats"].keys()) == {
        "totalUniqueCourses",
        "totalLtpsRecords",
        "currentSemesterCourses",
        "academicYearsAvailable",
    }
    assert default_body["pagination"]["maxPages"] == 10

    history_res = client.get("/api/profile/courses?academicYear=all&semester=all&ltps=P&search=operating")
    assert history_res.status_code == 200
    history_body = history_res.json()
    assert history_body["totalGroups"] == 1
    assert history_body["groups"][0]["components"][0]["ltps"] == "P"
