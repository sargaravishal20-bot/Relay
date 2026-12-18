import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, CheckCheck, Hash, LogOut, Moon, Plus, Radio, Send, Sun } from "lucide-react";
import { toast } from "sonner";
import { api, buildWebSocketUrl, clearAuth, getStoredAuth, saveAuth } from "./api/client";
import { LoginView } from "./components/LoginView";
import { NewChannelModal } from "./components/NewChannelModal";
import { NotificationsDrawer } from "./components/NotificationsDrawer";
import type { Message, NotificationItem, Room, User } from "./types";

export default function App() {
  const queryClient = useQueryClient();
  const [auth, setAuth] = useState<{ token: string | null; user: User | null }>(() => getStoredAuth());
  const [activeRoomId, setActiveRoomId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [onlineIds, setOnlineIds] = useState<Set<number>>(new Set());
  const [typingByRoom, setTypingByRoom] = useState<Record<number, string | null>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const activeRoomRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  activeRoomRef.current = activeRoomId;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  const roomsQuery = useQuery({
    queryKey: ["rooms", auth.user?.id],
    queryFn: api.listRooms,
    enabled: Boolean(auth.token),
  });

  useEffect(() => {
    if (roomsQuery.data && roomsQuery.data.length > 0 && activeRoomId === null) {
      setActiveRoomId(roomsQuery.data[0].id);
    }
  }, [roomsQuery.data, activeRoomId]);

  const messagesQuery = useQuery({
    queryKey: ["messages", activeRoomId],
    queryFn: () => api.listMessages(activeRoomId!),
    enabled: Boolean(auth.token) && activeRoomId !== null,
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications", auth.user?.id],
    queryFn: api.listNotifications,
    enabled: Boolean(auth.token),
  });

  // Mark active room read when opened
  useEffect(() => {
    if (!auth.token || activeRoomId === null) return;
    api.markRoomRead(activeRoomId).then(() => {
      queryClient.setQueryData<Room[]>(["rooms", auth.user?.id], (old) =>
        old?.map((r) => (r.id === activeRoomId ? { ...r, unread_count: 0 } : r))
      );
    }).catch(() => {});
  }, [activeRoomId, auth.token, auth.user?.id, queryClient]);

  // Persistent WebSocket connection + heartbeat
  useEffect(() => {
    if (!auth.token) return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    function connect() {
      if (cancelled || !auth.token) return;
      const ws = new WebSocket(buildWebSocketUrl(auth.token));
      wsRef.current = ws;

      ws.onopen = () => {
        setSocketConnected(true);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string);

          if (data.type === "presence:snapshot") {
            setOnlineIds(new Set<number>(data.online_user_ids ?? []));
          } else if (data.type === "presence:update") {
            setOnlineIds((prev) => {
              const next = new Set(prev);
              if (data.online) next.add(data.user_id);
              else next.delete(data.user_id);
              return next;
            });
          } else if (data.type === "typing") {
            setTypingByRoom((prev) => ({
              ...prev,
              [data.room_id]: data.is_typing ? data.user_name : null,
            }));
          } else if (data.type === "message:new") {
            const msg = data.message as Message;
            queryClient.setQueryData<Message[]>(["messages", msg.room_id], (old) => {
              if (!old) return [msg];
              if (old.some((m) => m.id === msg.id)) return old;
              return [...old, msg];
            });
            queryClient.setQueryData<Room[]>(["rooms", auth.user?.id], (old) =>
              old?.map((r) => {
                if (r.id !== msg.room_id) return r;
                const isViewing = activeRoomRef.current === msg.room_id;
                return {
                  ...r,
                  last_message: msg.body,
                  last_message_at: msg.created_at,
                  unread_count:
                    isViewing || msg.sender_id === auth.user?.id ? 0 : r.unread_count + 1,
                };
              })
            );
            if (activeRoomRef.current === msg.room_id && msg.sender_id !== auth.user?.id) {
              ws.send(JSON.stringify({ type: "room:read", room_id: msg.room_id }));
            }
          } else if (data.type === "notification:new") {
            const notif = data.notification as NotificationItem;
            queryClient.setQueryData<NotificationItem[]>(["notifications", auth.user?.id], (old) => [
              notif,
              ...(old ?? []),
            ]);
            toast.info(notif.title, { description: notif.body });
          } else if (data.type === "receipt:update") {
            if (data.user_id !== auth.user?.id) {
              queryClient.invalidateQueries({ queryKey: ["messages", data.room_id] });
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setSocketConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [auth.token, auth.user?.id, queryClient]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messagesQuery.data]);

  async function handleLogin(email: string, password: string) {
    try {
      const res = await api.login(email, password);
      saveAuth(res.access_token, res.user);
      setAuth({ token: res.access_token, user: res.user });
      setActiveRoomId(null);
      toast.success(`Signed in as ${res.user.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Login failed");
      throw err;
    }
  }

  function handleLogout() {
    clearAuth();
    wsRef.current?.close();
    setAuth({ token: null, user: null });
    setActiveRoomId(null);
    queryClient.clear();
  }

  function emitTyping(isTyping: boolean) {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || activeRoomId === null) return;
    wsRef.current.send(
      JSON.stringify({ type: "typing", room_id: activeRoomId, is_typing: isTyping })
    );
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    emitTyping(val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => emitTyping(false), 1800);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || activeRoomId === null) return;
    setDraft("");
    emitTyping(false);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: "message:send", room_id: activeRoomId, body: text })
      );
    } else {
      await api.sendMessageRest(activeRoomId, text);
    }
  }

  async function handleCreateChannel(name: string, description: string) {
    try {
      const created = await api.createChannel(name, description);
      await queryClient.invalidateQueries({ queryKey: ["rooms"] });
      setActiveRoomId(created.id);
      toast.success(`Created ${created.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create channel");
      throw err;
    }
  }

  async function handleSelectNotification(notif: NotificationItem) {
    if (!notif.is_read) {
      await api.markNotificationRead(notif.id);
      queryClient.setQueryData<NotificationItem[]>(["notifications", auth.user?.id], (old) =>
        old?.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
    }
    setActiveRoomId(notif.room_id);
    setNotifOpen(false);
  }

  async function handleMarkAllRead() {
    await api.markAllNotificationsRead();
    queryClient.setQueryData<NotificationItem[]>(["notifications", auth.user?.id], (old) =>
      old?.map((n) => ({ ...n, is_read: true }))
    );
  }

  const rooms = roomsQuery.data ?? [];
  const channels = useMemo(() => rooms.filter((r) => r.kind === "channel"), [rooms]);
  const dms = useMemo(() => rooms.filter((r) => r.kind === "dm"), [rooms]);
  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null;
  const unreadNotifCount = (notificationsQuery.data ?? []).filter((n) => !n.is_read).length;
  const typingUser = activeRoomId !== null ? typingByRoom[activeRoomId] : null;

  if (!auth.token || !auth.user) {
    return <LoginView onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen max-w-6xl mx-auto px-3 sm:px-6 py-4 space-y-4">
      {/* Top Bar */}
      <header className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight">Relay</h1>
              <span
                className={`inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full border font-medium ${
                  socketConnected
                    ? "border-[var(--ok)]/40 bg-[var(--ok)]/10 text-[var(--ok)]"
                    : "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    socketConnected ? "bg-[var(--ok)]" : "bg-[var(--warn)]"
                  }`}
                />
                {socketConnected ? "Live Socket" : "Reconnecting"}
              </span>
            </div>
            <p className="text-xs text-[var(--muted)]">
              Signed in as <span className="font-semibold text-[var(--fg)]">{auth.user.name}</span> (@{auth.user.username})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNotifOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs sm:text-sm font-semibold flex items-center gap-2 hover:opacity-90"
          >
            <Bell className="w-4 h-4" />
            <span>Notifications</span>
            {unreadNotifCount > 0 && (
              <span className="font-mono text-xs px-1.5 py-0.5 rounded-full bg-black/25 leading-none">
                {unreadNotifCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            aria-label="Toggle theme"
            className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--fg)]"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-2 rounded-xl border border-[var(--border)] hover:border-[var(--fg)] text-xs font-semibold flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </header>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Sidebar: Channels & DMs */}
        <aside className="lg:col-span-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Channels
              </span>
              <button
                type="button"
                onClick={() => setNewChannelOpen(true)}
                className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> New
              </button>
            </div>
            <div className="space-y-1">
              {channels.map((room) => {
                const active = room.id === activeRoomId;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setActiveRoomId(room.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)]/10 font-semibold"
                        : "border-transparent hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Hash className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                      <span className="truncate">{room.name.replace(/^#\s*/, "")}</span>
                    </span>
                    {room.unread_count > 0 && (
                      <span className="font-mono text-xs px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] leading-none">
                        {room.unread_count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <div className="px-1 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Direct Messages
            </div>
            <div className="space-y-1">
              {dms.map((room) => {
                const active = room.id === activeRoomId;
                const isOnline =
                  room.peer_user_id !== null
                    ? onlineIds.has(room.peer_user_id) || room.peer_online
                    : false;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setActiveRoomId(room.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)]/10 font-semibold"
                        : "border-transparent hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isOnline ? "bg-[var(--ok)]" : "bg-[var(--muted)]/40"
                        }`}
                      />
                      <span className="truncate">{room.name}</span>
                    </span>
                    {room.unread_count > 0 && (
                      <span className="font-mono text-xs px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] leading-none">
                        {room.unread_count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Chat Stream */}
        <main className="lg:col-span-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm flex flex-col min-h-[500px] overflow-hidden">
          {activeRoom ? (
            <>
              <div className="px-4 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-bold">{activeRoom.name}</h2>
                  <p className="text-xs text-[var(--muted)]">{activeRoom.description}</p>
                </div>
                <span className="text-xs text-[var(--muted)] font-mono">
                  {onlineIds.size} online now
                </span>
              </div>

              <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[420px]">
                <AnimatePresence initial={false}>
                  {(messagesQuery.data ?? []).map((msg) => {
                    const mine = msg.sender_id === auth.user?.id;
                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                      >
                        <div className="text-xs text-[var(--muted)] mb-1 px-1">
                          <span className="font-semibold text-[var(--fg)]">
                            {mine ? "You" : msg.sender_name}
                          </span>{" "}
                          •{" "}
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm ${
                            mine
                              ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                              : msg.is_urgent
                              ? "bg-[var(--warn-soft)] border border-[var(--warn-border)]"
                              : "bg-[var(--surface-muted)] border border-[var(--border)]"
                          }`}
                        >
                          {msg.body}
                        </div>
                        {mine && (
                          <div className="text-[11px] text-[var(--muted)] mt-1 px-1 inline-flex items-center gap-1">
                            <CheckCheck className="w-3 h-3" />
                            {msg.read_count > 0 ? `Read by ${msg.read_count}` : "Delivered"}
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
                <div ref={messagesEndRef} />
              </div>

              {typingUser && (
                <div className="px-4 pb-2 flex items-center gap-2 text-xs text-[var(--muted)]">
                  <span>{typingUser} is typing</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] dot-1" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] dot-2" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] dot-3" />
                  </span>
                </div>
              )}

              <div className="px-3 pt-2 border-t border-[var(--border)] bg-[var(--surface-muted)]/50 space-y-2 pb-3">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[var(--muted)]">Quick mention:</span>
                  {["@riya", "@karan", "@aman", "@all"].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}${tag} `)}
                      className="px-2 py-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-xs"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleSend} className="flex gap-2">
                  <input
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder={`Message ${activeRoom.name}...`}
                    className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-90 shrink-0"
                  >
                    <Send className="w-4 h-4" /> Send
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-[var(--muted)]">
              Select a channel or direct message to start chatting.
            </div>
          )}
        </main>
      </div>

      <NotificationsDrawer
        open={notifOpen}
        notifications={notificationsQuery.data ?? []}
        onClose={() => setNotifOpen(false)}
        onSelectNotification={handleSelectNotification}
        onMarkAllRead={handleMarkAllRead}
      />

      <NewChannelModal
        open={newChannelOpen}
        onClose={() => setNewChannelOpen(false)}
        onCreate={handleCreateChannel}
      />
    </div>
  );
}
