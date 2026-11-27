import { recommend } from "@/lib/engine";
import { bad, loadContext, readBody, sanitizeSession } from "../_util";

// POST /api/recommend { subjectId, session?, store? } → recommendation for the current review state
export async function POST(req: Request) {
  const body = await readBody(req);
  const { subject, subjectId, store } = loadContext(body);
  if (!subject) return bad("Unknown property");
  const session = sanitizeSession(subjectId, body.session);
  return Response.json({ subject, session, recommendation: recommend(subject, session, store), store });
}
