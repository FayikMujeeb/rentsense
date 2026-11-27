import { handleMessage } from "@/lib/copilot";
import { bad, loadContext, readBody, sanitizeSession } from "../_util";

// POST /api/chat { subjectId, message, session?, store? } → copilot reply + updated session, price and learnings
export async function POST(req: Request) {
  const body = await readBody(req);
  const { subject, subjectId, store } = loadContext(body);
  if (!subject) return bad("Unknown property");
  const message = typeof body.message === "string" ? body.message : "";
  if (message.length > 2000) return bad("Message too long");
  const session = sanitizeSession(subjectId, body.session);
  const result = handleMessage(subject, session, store, message);
  return Response.json({ ...result, store });
}
