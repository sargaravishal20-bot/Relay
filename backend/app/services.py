import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Message, Notification, Room, RoomMember, User
from app.schemas import MessageOut, NotificationOut
from app.ws_manager import manager

MENTION_RE = re.compile(r"@([a-zA-Z0-9_]+)")


def extract_mentions(body: str) -> tuple[bool, set[str]]:
    tokens = {m.lower() for m in MENTION_RE.findall(body)}
    is_all = "all" in tokens
    tokens.discard("all")
    return is_all, tokens


def serialize_message(msg: Message, members: list[RoomMember]) -> MessageOut:
    read_count = sum(
        1 for mem in members if mem.user_id != msg.sender_id and mem.last_read_message_id >= msg.id
    )
    return MessageOut(
        id=msg.id,
        room_id=msg.room_id,
        sender_id=msg.sender_id,
        sender_name=msg.sender.name,
        sender_username=msg.sender.username,
        body=msg.body,
        is_urgent=msg.is_urgent,
        read_count=read_count,
        created_at=msg.created_at,
    )


async def persist_and_broadcast_message(
    db: Session,
    room: Room,
    sender: User,
    body: str,
) -> MessageOut:
    """Save message, generate @mention/DM notifications, and push live via WebSockets."""
    members = db.scalars(select(RoomMember).where(RoomMember.room_id == room.id)).all()
    member_ids = [m.user_id for m in members]

    is_all, mentioned_usernames = extract_mentions(body)
    is_urgent = is_all or bool(mentioned_usernames)

    msg = Message(
        room_id=room.id,
        sender_id=sender.id,
        body=body.strip(),
        is_urgent=is_urgent,
    )
    db.add(msg)
    db.flush()

    for mem in members:
        if mem.user_id == sender.id:
            mem.last_read_message_id = max(mem.last_read_message_id, msg.id)

    # Determine notification recipients
    target_users: dict[int, tuple[str, str]] = {}
    if is_all:
        for uid in member_ids:
            if uid != sender.id:
                target_users[uid] = ("broadcast", f"Urgent @all in {room.name}")
    elif mentioned_usernames:
        mentioned_users = db.scalars(
            select(User).where(User.username.in_(mentioned_usernames))
        ).all()
        for u in mentioned_users:
            if u.id in member_ids and u.id != sender.id:
                target_users[u.id] = ("mention", f"{sender.name.split()[0]} mentioned you in {room.name}")

    if room.kind == "dm":
        for uid in member_ids:
            if uid != sender.id and uid not in target_users:
                target_users[uid] = ("dm", f"Direct message from {sender.name}")

    created_notifs: list[tuple[int, Notification]] = []
    for uid, (kind, title) in target_users.items():
        notif = Notification(
            user_id=uid,
            room_id=room.id,
            message_id=msg.id,
            kind=kind,
            title=title,
            body=msg.body[:280],
            is_read=False,
        )
        db.add(notif)
        created_notifs.append((uid, notif))

    db.commit()
    db.refresh(msg)

    msg_out = serialize_message(msg, members)
    await manager.send_to_users(
        member_ids,
        {
            "type": "message:new",
            "message": msg_out.model_dump(mode="json"),
        },
    )

    for uid, notif in created_notifs:
        db.refresh(notif)
        await manager.send_to_user(
            uid,
            {
                "type": "notification:new",
                "notification": NotificationOut.model_validate(notif).model_dump(mode="json"),
            },
        )

    return msg_out
