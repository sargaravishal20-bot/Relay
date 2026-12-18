import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.routers.ws as ws_router
from app.database import Base, get_db
from app.main import app
from app.seed import ensure_seed_data
from app.ws_manager import manager


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "test_relay.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSession() as session:
        ensure_seed_data(session)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(ws_router, "SessionLocal", TestingSession)
    manager._connections.clear()

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    manager._connections.clear()


def _login(client: TestClient, email: str) -> tuple[str, dict]:
    res = client.post("/api/auth/login", json={"email": email, "password": "relay123"})
    assert res.status_code == 200, res.text
    data = res.json()
    return data["access_token"], data["user"]


def test_seeded_rooms_and_notifications(client: TestClient):
    token, user = _login(client, "riya@relay.dev")
    assert user["username"] == "riya"

    rooms_res = client.get("/api/rooms", headers={"Authorization": f"Bearer {token}"})
    assert rooms_res.status_code == 200
    rooms = rooms_res.json()
    assert len(rooms) >= 4

    notifs_res = client.get("/api/notifications", headers={"Authorization": f"Bearer {token}"})
    assert notifs_res.status_code == 200
    assert len(notifs_res.json()) == 2


def test_websocket_realtime_message_typing_and_mention_notification(client: TestClient):
    riya_token, riya = _login(client, "riya@relay.dev")
    karan_token, karan = _login(client, "karan@relay.dev")
    aman_token, _ = _login(client, "aman@relay.dev")

    rooms = client.get("/api/rooms", headers={"Authorization": f"Bearer {riya_token}"}).json()
    ops_room = next(r for r in rooms if r["slug"] == "campus-ops")

    with client.websocket_connect(f"/ws?token={riya_token}") as ws_riya:
        snap = ws_riya.receive_json()
        assert snap["type"] == "presence:snapshot"
        assert riya["id"] in snap["online_user_ids"]

        with client.websocket_connect(f"/ws?token={karan_token}") as ws_karan:
            _ = ws_karan.receive_json()  # presence:snapshot
            presence_ev = ws_riya.receive_json()
            assert presence_ev == {"type": "presence:update", "user_id": karan["id"], "online": True}

            # Typing indicator broadcast
            ws_karan.send_json({"type": "typing", "room_id": ops_room["id"], "is_typing": True})
            typing_ev = ws_riya.receive_json()
            assert typing_ev["type"] == "typing"
            assert typing_ev["is_typing"] is True

            # Send message mentioning online @riya and offline @aman
            ws_karan.send_json({
                "type": "message:send",
                "room_id": ops_room["id"],
                "body": "@riya @aman check switch rack 2",
            })

            # Karan receives live message:new
            karan_msg = ws_karan.receive_json()
            assert karan_msg["type"] == "message:new"
            assert karan_msg["message"]["is_urgent"] is True

            # Riya receives live message:new AND live notification:new
            riya_msg = ws_riya.receive_json()
            assert riya_msg["type"] == "message:new"
            riya_notif = ws_riya.receive_json()
            assert riya_notif["type"] == "notification:new"
            assert "mentioned you" in riya_notif["notification"]["title"]

    # Offline user Aman still gets persistent notification on fetch
    aman_notifs = client.get("/api/notifications", headers={"Authorization": f"Bearer {aman_token}"}).json()
    assert any("switch rack 2" in n["body"] for n in aman_notifs)


def test_create_channel_and_mark_read(client: TestClient):
    riya_token, _ = _login(client, "riya@relay.dev")
    create_res = client.post(
        "/api/rooms",
        headers={"Authorization": f"Bearer {riya_token}"},
        json={"name": "exam-cell", "description": "Exam lab coordination"},
    )
    assert create_res.status_code == 201
    assert create_res.json()["slug"] == "exam-cell"

    mark_res = client.post("/api/notifications/read-all", headers={"Authorization": f"Bearer {riya_token}"})
    assert mark_res.status_code == 200
    assert mark_res.json()["marked_read"] >= 2
