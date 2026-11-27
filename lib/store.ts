// Learning store.
// Server side: an in-memory store on globalThis (survives hot reloads and warm serverless invocations).
// Because Vercel can start a fresh instance at any time, the browser keeps a mirror in localStorage and
// sends it with every request; the server merges it in, so learnings are never lost mid-demo.
// Production swap: replace these functions with a database (Postgres) + vector index; the API stays the same.

import type { Learning, Store } from "./types";

const g = globalThis as unknown as { __rentsenseStore?: Store };

export function emptyStore(): Store {
  return { learnings: [], feedback: [], approvals: [] };
}

export function getStore(): Store {
  if (!g.__rentsenseStore) g.__rentsenseStore = emptyStore();
  return g.__rentsenseStore;
}

export function resetStore() {
  g.__rentsenseStore = emptyStore();
  return g.__rentsenseStore;
}

const newer = (a: { updatedAt?: string; at?: string }, b: { updatedAt?: string; at?: string }) =>
  (a.updatedAt ?? a.at ?? "") >= (b.updatedAt ?? b.at ?? "");

/** Merge a client mirror into the server store (union by id, newest wins). */
export function mergeStore(client?: Partial<Store> | null): Store {
  const s = getStore();
  if (!client) return s;
  const byId = new Map<string, Learning>(s.learnings.map((l) => [l.id, l]));
  for (const l of client.learnings ?? []) {
    if (!l || typeof l.id !== "string") continue;
    const cur = byId.get(l.id);
    if (!cur || newer(l, cur)) byId.set(l.id, l);
  }
  s.learnings = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const fb = new Map(s.feedback.map((f) => [f.id, f]));
  for (const f of client.feedback ?? []) if (f && typeof f.id === "string" && !fb.has(f.id)) fb.set(f.id, f);
  s.feedback = [...fb.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-300);
  const ap = new Map(s.approvals.map((a) => [a.subjectId + a.at, a]));
  for (const a of client.approvals ?? []) if (a && a.subjectId) ap.set(a.subjectId + a.at, a);
  s.approvals = [...ap.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-300);
  return s;
}

export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
