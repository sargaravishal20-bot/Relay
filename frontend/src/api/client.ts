import type { Message, NotificationItem, Room, User } from "../types";

const DEFAULT_PROD_API = "https://relay-api.onrender.com";
const API_BASE = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? DEFAULT_PROD_API : "")
).replace(/\/+$/, "");
const TOKEN_KEY = "relay_token";
const USER_KEY = "relay_user";

export function getStoredAuth(): { token: string | null; user: User | null } {
  const token = localStorage.getItem(TOKEN_KEY);
  const raw = localStorage.getItem(USER_KEY);
  if (!token || !raw) return { token: null, user: null };
  try {
    return { token, user: JSON.parse(raw) as User };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function buildWebSocketUrl(token: string): string {
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/i, "ws");
    return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = getStoredAuth();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  listRooms: () => request<Room[]>("/api/rooms"),

  createChannel: (name: string, description: string) =>
    request<Room>("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    }),

  listMessages: (roomId: number) => request<Message[]>(`/api/rooms/${roomId}/messages`),

  sendMessageRest: (roomId: number, body: string) =>
    request<Message>(`/api/rooms/${roomId}/messages`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),

  markRoomRead: (roomId: number) =>
    request<{ last_read_message_id: number }>(`/api/rooms/${roomId}/read`, { method: "POST" }),

  listNotifications: () => request<NotificationItem[]>("/api/notifications"),

  markNotificationRead: (id: number) =>
    request<NotificationItem>(`/api/notifications/${id}/read`, { method: "PATCH" }),

  markAllNotificationsRead: () =>
    request<{ marked_read: number }>("/api/notifications/read-all", { method: "POST" }),
};
