from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.database import SessionLocal
from app.models import Message, Room, RoomMember
from app.security import decode_user_from_token
from app.services import persist_and_broadcast_message
from app.ws_manager import manager

router = APIRouter(tags=["websocket"])


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(...)) -> None:
    db = SessionLocal()
    user = decode_user_from_token(token, db)
    if not user:
        db.close()
        await websocket.close(code=4001)
        return

    user_id = user.id
    user_name = user.name

    try:
        just_came_online = await manager.connect(user_id, websocket)
        await websocket.send_json(
            {
                "type": "presence:snapshot",
                "online_user_ids": manager.online_user_ids(),
            }
        )
        if just_came_online:
            other_ids = [uid for uid in manager.online_user_ids() if uid != user_id]
            await manager.send_to_users(
                other_ids,
                {"type": "presence:update", "user_id": user_id, "online": True},
            )

        while True:
            data = await websocket.receive_json()
            event_type = data.get("type")

            if event_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if event_type == "typing":
                room_id = int(data.get("room_id", 0))
                is_typing = bool(data.get("is_typing", False))
                members = db.scalars(
                    select(RoomMember.user_id).where(RoomMember.room_id == room_id)
                ).all()
                if user_id in members:
                    targets = [uid for uid in members if uid != user_id]
                    await manager.send_to_users(
                        targets,
                        {
                            "type": "typing",
                            "room_id": room_id,
                            "user_id": user_id,
                            "user_name": user_name.split()[0],
                            "is_typing": is_typing,
                        },
                    )

            elif event_type == "message:send":
                room_id = int(data.get("room_id", 0))
                body = str(data.get("body", "")).strip()
                if not body:
                    continue
                room = db.get(Room, room_id)
                member = db.scalar(
                    select(RoomMember).where(
                        RoomMember.room_id == room_id, RoomMember.user_id == user_id
                    )
                )
                if room and member:
                    fresh_user = db.get(type(user), user_id)
                    if fresh_user:
                        await persist_and_broadcast_message(db, room, fresh_user, body)

            elif event_type == "room:read":
                room_id = int(data.get("room_id", 0))
                member = db.scalar(
                    select(RoomMember).where(
                        RoomMember.room_id == room_id, RoomMember.user_id == user_id
                    )
                )
                if member:
                    latest_id = (
                        db.scalar(
                            select(Message.id)
                            .where(Message.room_id == room_id)
                            .order_by(Message.id.desc())
                            .limit(1)
                        )
                        or 0
                    )
                    if latest_id > member.last_read_message_id:
                        member.last_read_message_id = latest_id
                        db.commit()
                        members = db.scalars(
                            select(RoomMember.user_id).where(RoomMember.room_id == room_id)
                        ).all()
                        await manager.send_to_users(
                            list(members),
                            {
                                "type": "receipt:update",
                                "room_id": room_id,
                                "user_id": user_id,
                                "last_read_message_id": latest_id,
                            },
                        )

    except WebSocketDisconnect:
        pass
    finally:
        went_offline = manager.disconnect(user_id, websocket)
        db.close()
        if went_offline:
            await manager.broadcast_all(
                {"type": "presence:update", "user_id": user_id, "online": False}
            )
