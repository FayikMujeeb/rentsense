import { mergeStore, resetStore } from "@/lib/store";
import { readBody, bad } from "../_util";
import type { Store } from "@/lib/types";


// POST /api/learnings { action: "list" | "toggle" | "reset", id?, store? }
export async function POST(req: Request) {
  const body = await readBody(req);
  const action = body.action;
  if (action === "reset") return Response.json({ store: resetStore() });
  const store = mergeStore((body.store as Partial<Store>) ?? null);
  if (action === "toggle") {
    const l = store.learnings.find((x) => x.id === body.id);
    if (!l) return bad("Unknown learning", 404);
    l.active = !l.active;
    l.updatedAt = new Date().toISOString();
  } else if (action !== "list") {
    return bad("Unknown action");
  }
  return Response.json({ store });
}
