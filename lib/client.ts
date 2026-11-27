// Browser-side persistence: mirror of the learning store + per-property review sessions and chat.
import type { ChatMessage, SessionState, Store } from "./types";

const STORE_KEY = "rentsense.store.v1";
const SESSIONS_KEY = "rentsense.sessions.v1";
const CHAT_KEY = "rentsense.chat.v1";

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const v = window.localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the server copy still works */
  }
}

export const loadStore = (): Store | null => read<Store | null>(STORE_KEY, null);
export const saveStore = (s: Store) => write(STORE_KEY, s);
export const loadSessions = (): Record<string, SessionState> => read(SESSIONS_KEY, {});
export function saveSession(s: SessionState) {
  const all = loadSessions();
  all[s.subjectId] = s;
  write(SESSIONS_KEY, all);
}
export const loadChat = (id: string): ChatMessage[] => read<Record<string, ChatMessage[]>>(CHAT_KEY, {})[id] ?? [];
export function saveChat(id: string, msgs: ChatMessage[]) {
  const all = read<Record<string, ChatMessage[]>>(CHAT_KEY, {});
  all[id] = msgs.slice(-80);
  write(CHAT_KEY, all);
}
export function clearAll() {
  [STORE_KEY, SESSIONS_KEY, CHAT_KEY].forEach((k) => window.localStorage.removeItem(k));
}

export async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
export const signedInr = (n: number) => (n >= 0 ? "+" : "−") + inr(Math.abs(n));
export const pct = (p: number, d = 1) => (p >= 0 ? "+" : "−") + Math.abs(p * 100).toFixed(d).replace(/\.0$/, "") + "%";
