import { applyAction } from "@/lib/copilot";
import type { ReviewAction } from "@/lib/types";
import { bad, loadContext, readBody, sanitizeSession } from "../_util";

const TYPES = new Set(["remove", "restore", "add", "weight", "correct", "rate", "learning_scope", "learning_off"]);

// POST /api/action { subjectId, action, session?, store? } → same shape as /api/chat
export async function POST(req: Request) {
  const body = await readBody(req);
  const { subject, subjectId, store } = loadContext(body);
  if (!subject) return bad("Unknown property");
  const action = body.action as ReviewAction | undefined;
  if (!action || typeof action !== "object" || !TYPES.has(String(action.type))) return bad("Unknown action");
  const session = sanitizeSession(subjectId, body.session);
  return Response.json({ ...applyAction(subject, session, store, action), store });
}
