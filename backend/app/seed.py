from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Message, Notification, Room, RoomMember, User
from app.security import hash_password


def ensure_seed_data(db: Session) -> None:
    """Seed realistic workspace users, channels, DMs, messages, and notifications once."""
    if db.scalar(select(User.id).limit(1)) is not None:
        return

    now = datetime.now(timezone.utc)

    riya = User(
        username="riya",
        name="Riya Sharma",
        email="riya@relay.dev",
        password_hash=hash_password("relay123"),
        role="admin",
        title="Lab Admin",
    )
    karan = User(
        username="karan",
        name="Karan Mehta",
        email="karan@relay.dev",
        password_hash=hash_password("relay123"),
        role="member",
        title="Lab Assistant",
    )
    aman = User(
        username="aman",
        name="Aman Patel",
        email="aman@relay.dev",
        password_hash=hash_password("relay123"),
        role="member",
        title="Backend Lead",
    )
    db.add_all([riya, karan, aman])
    db.flush()

    ch_ops = Room(
        slug="campus-ops",
        name="# campus-ops",
        kind="channel",
        description="Server notices, lab hardware updates, and urgent broadcasts",
    )
    ch_backend = Room(
        slug="backend-dev",
        name="# backend-dev",
        kind="channel",
        description="FastAPI WebSocket workers, DB migrations, and deployments",
    )
    dm_riya_karan = Room(
        slug="dm-riya-karan",
        name="Riya & Karan",
        kind="dm",
        description="Direct conversation",
    )
    dm_riya_aman = Room(
        slug="dm-riya-aman",
        name="Riya & Aman",
        kind="dm",
        description="Direct conversation",
    )
    db.add_all([ch_ops, ch_backend, dm_riya_karan, dm_riya_aman])
    db.flush()

    all_users = [riya, karan, aman]
    for room in (ch_ops, ch_backend):
        for u in all_users:
            db.add(RoomMember(room_id=room.id, user_id=u.id, last_read_message_id=0))

    for u in (riya, karan):
        db.add(RoomMember(room_id=dm_riya_karan.id, user_id=u.id, last_read_message_id=0))
    for u in (riya, aman):
        db.add(RoomMember(room_id=dm_riya_aman.id, user_id=u.id, last_read_message_id=0))
    db.flush()

    m1 = Message(
        room_id=ch_ops.id,
        sender_id=riya.id,
        body="Lab 2 router rebooted — all 28 PCs are back online.",
        created_at=now - timedelta(minutes=42),
    )
    m2 = Message(
        room_id=ch_ops.id,
        sender_id=karan.id,
        body="@riya Check Ticket #14 when free, projector HDMI cable needs swap.",
        is_urgent=True,
        created_at=now - timedelta(minutes=14),
    )
    m3 = Message(
        room_id=ch_backend.id,
        sender_id=aman.id,
        body="Added WebSocket heartbeat every 25s so mobile connections stay alive.",
        created_at=now - timedelta(minutes=25),
    )
    m4 = Message(
        room_id=dm_riya_karan.id,
        sender_id=karan.id,
        body="Can you send the monthly PDF report before 4 PM?",
        created_at=now - timedelta(minutes=6),
    )
    db.add_all([m1, m2, m3, m4])
    db.flush()

    db.add_all([
        Notification(
            user_id=riya.id,
            room_id=ch_ops.id,
            message_id=m2.id,
            kind="mention",
            title="Karan mentioned you in # campus-ops",
            body=m2.body,
            is_read=False,
            created_at=now - timedelta(minutes=14),
        ),
        Notification(
            user_id=riya.id,
            room_id=dm_riya_karan.id,
            message_id=m4.id,
            kind="dm",
            title="Direct message from Karan Mehta",
            body=m4.body,
            is_read=False,
            created_at=now - timedelta(minutes=6),
        ),
    ])
    db.commit()
