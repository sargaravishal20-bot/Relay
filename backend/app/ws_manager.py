from collections import defaultdict
from fastapi import WebSocket


class ConnectionManager:
    """Tracks active WebSocket connections per user for multi-tab real-time delivery."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: int, websocket: WebSocket) -> bool:
        """Register socket; returns True if user just transitioned from offline to online."""
        await websocket.accept()
        was_offline = len(self._connections[user_id]) == 0
        self._connections[user_id].add(websocket)
        return was_offline

    def disconnect(self, user_id: int, websocket: WebSocket) -> bool:
        """Unregister socket; returns True if user now has zero open tabs."""
        sockets = self._connections.get(user_id)
        if not sockets:
            return False
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(user_id, None)
            return True
        return False

    def online_user_ids(self) -> list[int]:
        return list(self._connections.keys())

    def is_online(self, user_id: int) -> bool:
        return bool(self._connections.get(user_id))

    async def send_to_user(self, user_id: int, payload: dict) -> None:
        sockets = list(self._connections.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)

    async def send_to_users(self, user_ids: list[int], payload: dict) -> None:
        for uid in set(user_ids):
            await self.send_to_user(uid, payload)

    async def broadcast_all(self, payload: dict) -> None:
        for uid in list(self._connections.keys()):
            await self.send_to_user(uid, payload)


manager = ConnectionManager()
