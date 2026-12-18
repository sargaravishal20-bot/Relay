import { AnimatePresence, motion } from "framer-motion";
import { AtSign, Bell, CheckCheck, MessageSquare, Radio, X } from "lucide-react";
import type { NotificationItem } from "../types";

interface NotificationsDrawerProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onSelectNotification: (notif: NotificationItem) => void;
  onMarkAllRead: () => void;
}

const kindIcon = {
  mention: AtSign,
  dm: MessageSquare,
  broadcast: Radio,
};

export function NotificationsDrawer({
  open,
  notifications,
  onClose,
  onSelectNotification,
  onMarkAllRead,
}: NotificationsDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 z-40"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-0 right-0 h-full w-full max-w-md bg-[var(--surface)] border-l border-[var(--border)] z-50 flex flex-col shadow-2xl"
          >
            <div className="p-4 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[var(--accent)]" /> Notifications
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Mentions, direct messages, and @all broadcasts
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="px-2.5 py-1.5 rounded-xl border border-[var(--border)] hover:border-[var(--fg)] text-xs font-semibold flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Read all
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl border border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {notifications.length === 0 ? (
                <div className="py-12 text-center text-sm text-[var(--muted)]">
                  No notifications yet.
                </div>
              ) : (
                notifications.map((n) => {
                  const Icon = kindIcon[n.kind] ?? Bell;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onSelectNotification(n)}
                      className={`w-full text-left rounded-xl border p-3.5 space-y-1 transition-colors ${
                        n.is_read
                          ? "border-[var(--border)] bg-[var(--surface-muted)]"
                          : "border-[var(--accent)] bg-[var(--accent)]/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          <Icon className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          {n.title}
                        </span>
                        <span className="text-[11px] text-[var(--muted)] shrink-0">
                          {new Date(n.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted)] line-clamp-2">{n.body}</p>
                    </button>
                  );
                })
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
