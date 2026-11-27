import { SUBJECTS, LEASES, LOCALITIES } from "@/lib/data";
import { recommend, emptySession } from "@/lib/engine";
import { mergeStore } from "@/lib/store";
import { readBody, sanitizeSession } from "../_util";
import type { Store } from "@/lib/types";


function list(store: Store, sessions: Record<string, unknown> = {}) {
  const properties = SUBJECTS.map((s) => {
    const session = sanitizeSession(s.id, sessions[s.id] ?? emptySession(s.id));
    const rec = recommend(s, session, store);
    return { ...s, recommendedRent: rec.finalRent, confidence: rec.confidenceLabel, low: rec.low, high: rec.high, approvedRent: session.approved?.rent ?? null };
  });
  return { properties, leaseCount: LEASES.length, localityCount: LOCALITIES.length };
}

// POST /api/properties { store?, sessions? } — same, but honouring the browser's learnings mirror and review sessions.
export async function POST(req: Request) {
  const body = await readBody(req);
  const store = mergeStore((body.store as Partial<Store>) ?? null);
  const sessions = body.sessions && typeof body.sessions === "object" ? (body.sessions as Record<string, unknown>) : {};
  return Response.json(list(store, sessions));
}
