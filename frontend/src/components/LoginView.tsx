import { useState } from "react";
import { motion } from "framer-motion";
import { Radio } from "lucide-react";

interface LoginViewProps {
  onLogin: (email: string, password: string) => Promise<void>;
}

const demoUsers = [
  { name: "Riya Sharma", title: "Lab Admin", email: "riya@relay.dev", pass: "relay123" },
  { name: "Karan Mehta", title: "Lab Assistant", email: "karan@relay.dev", pass: "relay123" },
  { name: "Aman Patel", title: "Backend Lead", email: "aman@relay.dev", pass: "relay123" },
];

export function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("riya@relay.dev");
  const [password, setPassword] = useState("relay123");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onLogin(email, password);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">Relay</h1>
            <p className="text-xs text-[var(--muted)]">
              Real-time team messaging &amp; notification workspace
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--muted)]">
            Pick a demo account (open 2 tabs to test live WebSocket chat)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {demoUsers.map((u) => {
              const selected = email === u.email;
              return (
                <button
                  key={u.email}
                  type="button"
                  onClick={() => {
                    setEmail(u.email);
                    setPassword(u.pass);
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    selected
                      ? "border-[var(--accent)] bg-[var(--accent)]/10"
                      : "border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--fg)]"
                  }`}
                >
                  <div className="text-xs font-bold truncate">{u.name.split(" ")[0]}</div>
                  <div className="text-[11px] text-[var(--muted)] truncate">{u.title}</div>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-semibold mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold hover:opacity-90"
          >
            {busy ? "Connecting..." : "Open Workspace"}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
