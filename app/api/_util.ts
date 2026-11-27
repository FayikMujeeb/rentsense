import { mergeStore } from "@/lib/store";
import { subjectById } from "@/lib/data";
import { emptySession } from "@/lib/engine";
import type { SessionState, Store } from "@/lib/types";

export function bad(msg: string, status = 400) {
  return Response.json({ error: msg }, { status });
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Validates and normalises the review session sent by the browser. */
export function sanitizeSession(subjectId: string, raw: unknown): SessionState {
  const base = emptySession(subjectId);
  if (!raw || typeof raw !== "object") return base;
  const s = raw as Partial<SessionState>;
  if (s.subjectId && s.subjectId !== subjectId) return base;
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, never>) : {});
  const arr = (v: unknown) => (Array.isArray(v) ? (v.filter((x) => typeof x === "string") as string[]) : []);
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  return {
    subjectId,
    excluded: obj(s.excluded),
    forceIncluded: arr(s.forceIncluded),
    extraComps: arr(s.extraComps),
    weights: obj(s.weights),
    rentOverrides: obj(s.rentOverrides),
    context: Array.isArray(s.context) ? s.context.filter((c) => c && typeof c.pct === "number" && typeof c.label === "string") : [],
    userAdjustPct: Math.max(-0.5, Math.min(0.5, num(s.userAdjustPct))),
    userAdjustAbs: Math.max(-100000, Math.min(100000, num(s.userAdjustAbs))),
    userSetPrice: typeof s.userSetPrice === "number" && s.userSetPrice > 0 ? s.userSetPrice : null,
    history: arr(s.history).slice(-25),
    approved: s.approved && typeof s.approved.rent === "number" ? s.approved : undefined,
  };
}

export function loadContext(body: Record<string, unknown>) {
  const subjectId = typeof body.subjectId === "string" ? body.subjectId : "";
  const subject = subjectById(subjectId);
  const store = mergeStore((body.store as Partial<Store>) ?? null);
  return { subject, subjectId, store };
}
