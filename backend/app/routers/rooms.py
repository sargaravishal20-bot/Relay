import re

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Message, Room, RoomMember, User
from app.schemas import MessageCreate, MessageOut, RoomCreate, RoomOut
from app.security import get_current_user
from app.services import persist_and_broadcast_message, serialize_message
from app.ws_manager import manager

router = APIRouter(prefix="/api/rooms", tags=["rooms"])


def _require_membership(db: Session, room_id: int, user_id: int) -> tuple[Room, RoomMember]:
    room = db.scalar(
        select(Room)
        .where(Room.id == room_id)
        .options(selectinload(Room.members).selectinload(RoomMember.user))
    )
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    membership = next((m for m in room.members if m.user_id == user_id), None)
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this room")
    return room, membership


@router.get("", response_model=list[RoomOut])
def list_my_rooms(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RoomOut]:
    rooms = db.scalars(
        select(Room)
        .join(RoomMember)
        .where(RoomMember.user_id == current_user.id)
        .options(
            selectinload(Room.members).selectinload(RoomMember.user),
            selectinload(Room.messages),
        )
        .order_by(Room.kind, Room.id)
    ).all()

    result: list[RoomOut] = []
    for room in rooms:
        my_mem = next(m for m in room.members if m.user_id == current_user.id)
        unread = sum(
            1
            for m in room.messages
            if m.id > my_mem.last_read_message_id and m.sender_id != current_user.id
        )
        last_msg = room.messages[-1] if room.messages else None

        display_name = room.name
        peer_id: int | None = None
        peer_online = False
        if room.kind == "dm":
            peer = next((m.user for m in room.members if m.user_id != current_user.id), None)
            if peer:
                display_name = peer.name
                peer_id = peer.id
                peer_online = manager.is_online(peer.id)

        result.append(
            RoomOut(
                id=room.id,
                slug=room.slug,
                name=display_name,
                kind=room.kind,
                description=room.description,
                unread_count=unread,
                last_message=last_msg.body if last_msg else None,
                last_message_at=last_msg.created_at if last_msg else None,
                peer_user_id=peer_id,
                peer_online=peer_online,
            )
        )
    return result


@router.post("", response_model=RoomOut, status_code=status.HTTP_201_CREATED)
def create_channel(
    payload: RoomCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RoomOut:
    clean_name = payload.name.strip().lstrip("#").strip()
    slug = re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-")
    if not slug:
        raise HTTPException(status_code=400, detail="Invalid channel name")
    if db.scalar(select(Room).where(Room.slug == slug)):
        raise HTTPException(status_code=409, detail="Channel already exists")

    room = Room(
        slug=slug,
        name=f"# {clean_name}",
        kind="channel",
        description=payload.description.strip() or "Team channel",
    )
    db.add(room)
    db.flush()

    all_users = db.scalars(select(User)).all()
    for u in all_users:
        db.add(RoomMember(room_id=room.id, user_id=u.id, last_read_message_id=0))
    db.commit()
    db.refresh(room)

    return RoomOut(
        id=room.id,
        slug=room.slug,
        name=room.name,
        kind=room.kind,
        description=room.description,
        unread_count=0,
    )


@router.get("/{room_id}/messages", response_model=list[MessageOut])
def get_room_messages(
    room_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MessageOut]:
    room, _ = _require_membership(db, room_id, current_user.id)
    messages = db.scalars(
        select(Message)
        .where(Message.room_id == room.id)
        .options(selectinload(Message.sender))
        .order_by(Message.created_at.asc(), Message.id.asc())
    ).all()
    return [serialize_message(m, room.members) for m in messages]


@router.post("/{room_id}/messages", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
async def send_room_message(
    room_id: int,
    payload: MessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageOut:
    room, _ = _require_membership(db, room_id, current_user.id)
    return await persist_and_broadcast_message(db, room, current_user, payload.body)


@router.post("/{room_id}/read")
async def mark_room_read(
    room_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    room, membership = _require_membership(db, room_id, current_user.id)
    latest_id = db.scalar(
        select(Message.id).where(Message.room_id == room.id).order_by(Message.id.desc()).limit(1)
    ) or 0

    if latest_id > membership.last_read_message_id:
        membership.last_read_message_id = latest_id
        db.commit()
        member_ids = [m.user_id for m in room.members]
        await manager.send_to_users(
            member_ids,
            {
                "type": "receipt:update",
                "room_id": room.id,
                "user_id": current_user.id,
                "last_read_message_id": latest_id,
            },
        )
    return {"last_read_message_id": latest_id}
