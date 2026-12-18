export interface User {
  id: number;
  username: string;
  name: string;
  email: string;
  role: string;
  title: string;
  online: boolean;
}

export interface Room {
  id: number;
  slug: string;
  name: string;
  kind: "channel" | "dm";
  description: string;
  unread_count: number;
  last_message: string | null;
  last_message_at: string | null;
  peer_user_id: number | null;
  peer_online: boolean;
}

export interface Message {
  id: number;
  room_id: number;
  sender_id: number;
  sender_name: string;
  sender_username: string;
  body: string;
  is_urgent: boolean;
  read_count: number;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  room_id: number;
  message_id: number | null;
  kind: "mention" | "dm" | "broadcast";
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}
