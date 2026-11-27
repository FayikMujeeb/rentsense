"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, clearAll, inr, loadStore, saveStore } from "@/lib/client";
import type { Learning, LearningKind, Store } from "@/lib/types";

const KIND: Record<LearningKind, { title: string; desc: string; icon: string }> = {
  factor_weight: { title: "Factor importance", desc: "How much a location or property factor should move price and comp similarity.", icon: "W" },
  comp_rule: { title: "Comparable selection rules", desc: "Which leases should never be used as comps — applied automatically before ranking.", icon: "R" },
  premium_rule: { title: "Premiums & discounts", desc: "Property features the comps can't see. Auto-applied when a listing's notes mention the keyword.", icon: "P" },
  calibration: { title: "Locality calibration", desc: "Learned from approved prices: how far the team's final price sits from the model, per locality.", icon: "C" },
};

export default function LearningsPage() {
  const [store, setStore] = useState<Store | null>(null);
  const [impact, setImpact] = useState<Record<string, { id: string; title: string }[]>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ store: Store; impact: Record<string, { id: string; title: string }[]> }>("/api/learnings", { action: "list", store: loadStore() })
      .then((d) => {
        setStore(d.store);
        setImpact(d.impact);
        saveStore(d.store);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function toggle(l: Learning) {
    setBusy(true);
    try {
      const d = await api<{ store: Store; impact: Record<string, { id: string; title: string }[]> }>("/api/learnings", { action: "toggle", id: l.id, store: loadStore() });
      setStore(d.store);
      setImpact(d.impact);
      saveStore(d.store);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm("Reset all learnings, feedback history and review sessions in this demo? This can't be undone.")) return;
    setBusy(true);
    try {
      clearAll();
      const d = await api<{ store: Store }>("/api/learnings", { action: "reset" });
      setStore(d.store);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const kinds = Object.keys(KIND) as LearningKind[];

  return (
    <main className="page" style={{ maxWidth: 1180 }}>
      <div className="subject-h">
        <div>
          <h1>Learnings</h1>
          <div className="sub" style={{ marginTop: 4, maxWidth: 760 }}>
            Everything the copilot has learned from pricing-team feedback. Learnings are reused on future recommendations, each one is traceable to the feedback that created it, and any can be
            switched off.
          </div>
        </div>
        <button className="btn danger" onClick={reset} disabled={busy}>
          Reset demo data
        </button>
      </div>

      <div className="notice" style={{ marginBottom: 16 }}>
        Prototype storage: learnings live in server memory and are mirrored in this browser, so they survive page reloads and new server instances. Production would use a database with review and
        approval of learnings before they go live (see <Link href="/approach#loop">feedback loop</Link>).
      </div>
      {error && <div className="error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", alignItems: "start" }}>
        <div className="grid">
          {kinds.map((k) => {
            const items = store?.learnings.filter((l) => l.kind === k) ?? [];
            return (
              <section className="card" key={k}>
                <div className="card-h">
                  <div>
                    <h2>{KIND[k].title}</h2>
                    <div className="sub small">{KIND[k].desc}</div>
                  </div>
                  <span className="pill">{items.filter((i) => i.active).length} active</span>
                </div>
                <div className="card-b">
                  {!store && <div className="sub">Loading…</div>}
                  {store && items.length === 0 && <div className="sub small">Nothing learned yet.</div>}
                  <div className="learn-list">
                    {items.map((l) => (
                      <div key={l.id} className={"learn-item " + (l.active ? "" : "off")}>
                        <span className="ic">{KIND[k].icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 560 }}>{l.text}</div>
                          <div className="sub tiny" style={{ marginTop: 2 }}>
                            Scope: {l.scope} · used in {l.timesApplied} approved price{l.timesApplied === 1 ? "" : "s"} · updated {new Date(l.updatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                          {(impact[l.id]?.length ?? 0) > 0 && (
                            <div className="tiny" style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                              <span className="sub">Affects:</span>
                              {impact[l.id].map((p) => (
                                <Link key={p.id} href={`/price/${p.id}`} className="pill brand" style={{ fontSize: 11 }}>
                                  {p.title}
                                </Link>
                              ))}
                            </div>
                          )}
                          {l.evidence.length > 0 && (
                            <div className="sub tiny" style={{ marginTop: 4 }}>
                              Evidence: {l.evidence.slice(-3).join(" · ")}
                            </div>
                          )}
                        </div>
                        <button className={"toggle " + (l.active ? "on" : "")} aria-label={(l.active ? "Turn off " : "Turn on ") + l.text} onClick={() => toggle(l)} disabled={busy} />
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        <div className="grid">
          <section className="card">
            <div className="card-h">
              <h2>Approved prices</h2>
              <span className="pill">{store?.approvals.length ?? 0}</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Property</th>
                    <th className="r">Model</th>
                    <th className="r">Approved</th>
                  </tr>
                </thead>
                <tbody>
                  {(store?.approvals ?? []).slice().reverse().map((a) => (
                    <tr key={a.subjectId + a.at}>
                      <td>
                        <Link href={`/price/${a.subjectId}`}>{store?.feedback.find((f) => f.subjectId === a.subjectId)?.subjectTitle ?? a.subjectId}</Link>
                        <div className="sub small">{a.locality}</div>
                      </td>
                      <td className="r num">{inr(Math.round(a.modelRent / 500) * 500)}</td>
                      <td className="r num" style={{ fontWeight: 600 }}>
                        {inr(a.finalRent)}
                      </td>
                    </tr>
                  ))}
                  {store && store.approvals.length === 0 && (
                    <tr>
                      <td colSpan={3} className="sub small">
                        No approvals yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-h">
              <h2>Feedback log</h2>
              <span className="pill">{store?.feedback.length ?? 0}</span>
            </div>
            <div className="card-b" style={{ maxHeight: 640, overflowY: "auto", display: "grid", gap: 10 }}>
              {store && store.feedback.length === 0 && <div className="sub small">Every message to the copilot is logged here with its interpreted intent and effect on price.</div>}
              {(store?.feedback ?? []).slice().reverse().map((f) => (
                <div key={f.id} style={{ borderBottom: "1px solid var(--line-2)", paddingBottom: 8 }}>
                  <div className="small">“{f.message}”</div>
                  <div className="sub tiny" style={{ marginTop: 2 }}>
                    <span className="pill" style={{ fontSize: 10, padding: "0 6px" }}>
                      {f.intent.replace(/_/g, " ")}
                    </span>{" "}
                    {f.effect} · {f.subjectTitle} · {new Date(f.at).toLocaleTimeString("en-IN", { timeStyle: "short" })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
