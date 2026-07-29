from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

EXPECTED_TURN_KEYS = {
    "turn_meta",
    "user_input",
    "nlu",
    "decision",
    "action",
    "state",
    "message",
    "performance",
}


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_create_session_returns_session_id():
    response = client.post("/sessions", json={})
    assert response.status_code == 200
    body = response.json()
    assert body["session_id"]
    assert body["stage"] == "START"


def test_debug_turn_with_session_returns_turn_result():
    create = client.post("/sessions", json={})
    session_id = create.json()["session_id"]

    response = client.post(
        "/debug/turn",
        json={"session_id": session_id, "text": "I'd like to book a haircut"},
    )
    assert response.status_code == 200
    body = response.json()
    assert EXPECTED_TURN_KEYS.issubset(body.keys())
    assert body["turn_meta"]["session_id"] == session_id
    assert body["user_input"]["raw_text"] == "I'd like to book a haircut"
    assert body["performance"]["persist_deferred"] is True


def test_debug_turn_without_session_id_rejected():
    response = client.post(
        "/debug/turn",
        json={"text": "I'd like to book a haircut"},
    )
    assert response.status_code == 422


def test_debug_turn_invalid_session():
    response = client.post(
        "/debug/turn",
        json={
            "session_id": "00000000-0000-0000-0000-000000000000",
            "text": "hello",
        },
    )
    assert response.status_code == 404


def test_debug_turn_empty_text():
    create = client.post("/sessions", json={})
    session_id = create.json()["session_id"]
    response = client.post(
        "/debug/turn",
        json={"session_id": session_id, "text": "   "},
    )
    assert response.status_code == 422
