import { mergeStore, resetStore } from "@/lib/store";
import { readBody, bad } from "../_util";
import type { Store } from "@/lib/types";
import { SUBJECTS } from "@/lib/data";
import { learningApplies } from "@/lib/engine";

/** Which properties in the queue each learning currently touches. */
function impact(store: Store) {
  const out: Record<string, { id: string; title: string }[]> = {};
  for (const l of store.learnings) {
    out[l.id] = SUBJECTS.filter((s) => {
      if (l.kind === "calibration") return s.locality === l.scope;
      if (!learningApplies({ ...l, active: true }, s.locality)) return false;
      if (l.kind === "premium_rule") return !!l.keyword && s.notes.toLowerCase().includes(l.keyword.toLowerCase());
      return true;
    }).map((s) => ({ id: s.id, title: s.title }));
  }
  return out;
}


// POST /api/learnings { action: "list" | "toggle" | "reset", id?, store? }
export async function POST(req: Request) {
  const body = await readBody(req);
  const action = body.action;
  if (action === "reset") return Response.json({ store: resetStore(), impact: {} });
  const store = mergeStore((body.store as Partial<Store>) ?? null);
  if (action === "toggle") {
    const l = store.learnings.find((x) => x.id === body.id);
    if (!l) return bad("Unknown learning", 404);
    l.active = !l.active;
    l.updatedAt = new Date().toISOString();
  } else if (action !== "list") {
    return bad("Unknown action");
  }
  return Response.json({ store, impact: impact(store) });
}
