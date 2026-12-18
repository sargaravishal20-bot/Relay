from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=4)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    name: str
    email: str
    role: str
    title: str
    online: bool = False


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class MessageOut(BaseModel):
    id: int
    room_id: int
    sender_id: int
    sender_name: str
    sender_username: str
    body: str
    is_urgent: bool
    read_count: int
    created_at: datetime


class MessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class RoomOut(BaseModel):
    id: int
    slug: str
    name: str
    kind: str
    description: str
    unread_count: int
    last_message: str | None = None
    last_message_at: datetime | None = None
    peer_user_id: int | None = None
    peer_online: bool = False


class RoomCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=200)


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    room_id: int
    message_id: int | None
    kind: str
    title: str
    body: str
    is_read: bool
    created_at: datetime
