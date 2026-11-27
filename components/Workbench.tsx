"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, inr, loadChat, loadSessions, loadStore, pct, saveChat, saveSession, saveStore, signedInr } from "@/lib/client";
import type { ChatMessage, CompResult, Recommendation, SessionState, Store, Subject } from "@/lib/types";
import RichText from "./RichText";

const CompMap = dynamic(() => import("./CompMap"), { ssr: false, loading: () => <div className="map empty">Loading map…</div> });

interface RecResponse {
  subject: Subject;
  session: SessionState;
  recommendation: Recommendation;
  store: Store;
}
interface ChatResponse {
  reply: string;
  chips: string[];
  learned: string[];
  intent: string;
  session: SessionState;
  recommendation: Recommendation;
  store: Store;
}

const STARTERS = ["Why this price?", "Compare with the rule-based price", "How much is road noise costing?", "Remove the least similar comp"];

export default function Workbench({ id }: { id: string }) {
  const [subject, setSubject] = useState<Subject | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chips, setChips] = useState<string[]>(STARTERS);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [approveVal, setApproveVal] = useState("");
  const msgsRef = useRef<HTMLDivElement>(null);

  // initial load: restore this property's review session + chat from the browser
  useEffect(() => {
    const saved = loadSessions()[id];
    api<RecResponse>("/api/recommend", { subjectId: id, session: saved ?? null, store: loadStore() })
      .then((d) => {
        setSubject(d.subject);
        setSession(d.session);
        setRec(d.recommendation);
        saveStore(d.store);
        const chat = loadChat(id);
        setMessages(
          chat.length
            ? chat
            : [
                {
                  role: "assistant",
                  at: new Date().toISOString(),
                  text: `I recommend **${inr(d.recommendation.finalRent)}/month** for ${d.subject.title} (range ${inr(d.recommendation.low)}–${inr(d.recommendation.high)}, ${d.recommendation.confidenceLabel.toLowerCase()} confidence), vs ${inr(d.recommendation.ruleBasedRent)} from the rule-based method.\n\nAsk me why, remove or re-weight comps, or tell me what the comps are missing — I'll update the price and remember anything that generalises.`,
                },
              ],
        );
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    msgsRef.current?.scrollTo({ top: msgsRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const send = useCallback(
    async (text: string) => {
      const msg = text.trim();
      if (!msg || busy || !session) return;
      setBusy(true);
      setError("");
      const userMsg: ChatMessage = { role: "user", text: msg, at: new Date().toISOString() };
      const pending = [...messages, userMsg];
      setMessages(pending);
      setInput("");
      try {
        const d = await api<ChatResponse>("/api/chat", { subjectId: id, message: msg, session, store: loadStore() });
        const from = rec?.finalRent ?? d.recommendation.finalRent;
        const reply: ChatMessage = {
          role: "assistant",
          text: d.reply,
          at: new Date().toISOString(),
          learned: d.learned.length ? d.learned : undefined,
          priceChange: from !== d.recommendation.finalRent ? { from, to: d.recommendation.finalRent } : undefined,
        };
        const next = [...pending, reply];
        setMessages(next);
        saveChat(id, next);
        setSession(d.session);
        saveSession(d.session);
        setRec(d.recommendation);
        setChips(d.chips);
        saveStore(d.store);
        setApproveVal("");
      } catch (e) {
        setError((e as Error).message);
        setMessages(messages);
      } finally {
        setBusy(false);
      }
    },
    [busy, session, messages, id, rec],
  );

  if (error && !subject) return <main className="page"><div className="error">Couldn&apos;t load this property: {error}. <Link href="/">Back to the queue</Link></div></main>;
  if (!subject || !rec || !session) return <main className="page"><div className="empty">Loading pricing workbench…</div></main>;

  const L = subject.location;
  const included = rec.comps.filter((c) => c.included);
  const maxContrib = Math.max(1, ...rec.contributions.map((c) => Math.abs(c.amount)));
  const lo = round500(Math.min(rec.low, rec.ruleBasedRent) * 0.97);
  const hi = round500(Math.max(rec.high, rec.ruleBasedRent) * 1.03);
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const gap = rec.finalRent / rec.ruleBasedRent - 1;
  const beforeUser = round500(rec.modelRent * (1 + rec.calibrationPct) * (1 + rec.contextPct));

  return (
    <main className="page">
      <div className="subject-h">
        <div>
          <div className="small sub">
            <Link href="/">Pricing queue</Link> / {subject.locality}
          </div>
          <h1 style={{ marginTop: 4 }}>{subject.title}</h1>
          <div className="sub">{subject.address}, Bengaluru</div>
          <div className="facts">
            <span className="pill">{subject.bhk} BHK</span>
            <span className="pill">{subject.sqft.toLocaleString("en-IN")} sq ft</span>
            <span className="pill">{subject.type}</span>
            <span className="pill">{subject.furnishing}</span>
            <span className="pill">
              Floor {subject.floor}/{subject.totalFloors}
            </span>
            <span className="pill">{subject.ageYears} yrs old</span>
            <span className="pill">{subject.parking} parking</span>
          </div>
          <div className="notes">
            <b>Listing notes:</b> {subject.notes}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>{session.approved ? <span className="pill pos">Approved at {inr(session.approved.rent)}</span> : <span className="pill warn">Needs review</span>}</div>
      </div>

      <div className="wb">
        <div className="wb-main">
          <div className="wb-top">
            {/* ---------------- price card ---------------- */}
            <section className="card">
              <div className="card-h">
                <h2>Recommended monthly rent</h2>
                <span className={"pill " + (rec.confidenceLabel === "High" ? "pos" : rec.confidenceLabel === "Medium" ? "info" : "warn")}>
                  {rec.confidenceLabel} confidence · {rec.confidence}/100
                </span>
              </div>
              <div className="card-b">
                <div className="price-row">
                  <div className="price-big num">{inr(rec.finalRent)}</div>
                  <span className={"pill " + (gap > 0.02 ? "pos" : gap < -0.02 ? "neg" : "")}>{pct(gap)} vs rule-based</span>
                </div>
                <div className="sub small" style={{ marginTop: 4 }}>
                  Likely range {inr(rec.low)} – {inr(rec.high)} · from {included.length} comparable leases
                </div>
                <div className="range" title="Recommended range; orange tick = rule-based quote">
                  <div className="band" style={{ left: pos(rec.low) + "%", width: pos(rec.high) - pos(rec.low) + "%" }} />
                  <div className="rule" style={{ left: pos(rec.ruleBasedRent) + "%" }} />
                  <div className="dot" style={{ left: pos(rec.finalRent) + "%" }} />
                </div>
                <div className="range-labels">
                  <span>{inr(lo)}</span>
                  <span style={{ color: "var(--accent)" }}>| rule-based {inr(rec.ruleBasedRent)}</span>
                  <span>{inr(hi)}</span>
                </div>

                <div className="steps num">
                  <div className="row">
                    <span>Comps-based model price</span>
                    <span>{inr(rec.modelRent)}</span>
                  </div>
                  {rec.calibrationPct !== 0 && (
                    <div className="row">
                      <span>Learned {subject.locality} calibration</span>
                      <span>{pct(rec.calibrationPct)}</span>
                    </div>
                  )}
                  {/* context premiums are listed individually below */}
                  {rec.contextPct !== 0 && (
                    <div className="row">
                      <span>Property context premiums</span>
                      <span>{pct(rec.contextPct)}</span>
                    </div>
                  )}
                  {(rec.userAdjustPct !== 0 || rec.userAdjustAbs !== 0 || rec.userSetPrice !== null) && (
                    <div className="row">
                      <span>Your adjustment</span>
                      <span>{rec.userSetPrice !== null ? `set to ${inr(rec.userSetPrice)}` : signedInr(rec.finalRent - beforeUser)}</span>
                    </div>
                  )}
                  <div className="row total">
                    <span>Recommendation</span>
                    <span>{inr(rec.finalRent)}</span>
                  </div>
                </div>

                {session.approved ? (
                  <div className="approved-banner">
                    ✓ Approved at {inr(session.approved.rent)} on {new Date(session.approved.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Keep chatting to revise, or type “reset”.
                  </div>
                ) : (
                  <form
                    className="approve"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = approveVal.replace(/[^\d]/g, "");
                      send(v ? `Approve at ₹${Number(v).toLocaleString("en-IN")}` : "Approve");
                    }}
                  >
                    <input aria-label="Final rent" inputMode="numeric" placeholder={inr(rec.finalRent)} value={approveVal} onChange={(e) => setApproveVal(e.target.value)} />
                    <button className="btn primary" disabled={busy}>
                      Approve price
                    </button>
                    <span className="sub small">Leave blank to accept {inr(rec.finalRent)}</span>
                  </form>
                )}
              </div>
            </section>

            {/* ---------------- map ---------------- */}
            <section className="card" style={{ display: "flex", flexDirection: "column" }}>
              <div className="card-h">
                <h2>Location &amp; comparables</h2>
                <div className="legend">
                  <span>
                    <i style={{ background: "#c2410c", borderRadius: 3 }} /> This home
                  </span>
                  <span>
                    <i style={{ background: "#127a70" }} /> Used
                  </span>
                  <span>
                    <i style={{ background: "#c4c9d1" }} /> Excluded
                  </span>
                </div>
              </div>
              <div style={{ flex: 1, minHeight: 340 }}>
                <CompMap subject={subject} comps={rec.comps} highlight={highlight} onSelect={(lid) => setOpen((o) => (o === lid ? null : lid))} />
              </div>
            </section>
          </div>

          <div className="wb-mid">
            {/* ---------------- drivers ---------------- */}
            <section className="card">
              <div className="card-h">
                <h2>What&apos;s driving the price</h2>
                <span className="sub small">vs a typical {subject.locality} home</span>
              </div>
              <div className="card-b">
                <div className="drivers">
                  {rec.contributions.slice(0, 9).map((c) => (
                    <div className="driver" key={c.factor} title={c.detail}>
                      <div className="lbl">
                        {c.label}
                        {c.missedByRules && <span className="tag-rules">rules miss</span>}
                      </div>
                      <div className="bar-wrap">
                        <div className="axis" />
                        <div className={"bar " + (c.amount >= 0 ? "pos" : "neg")} style={{ width: (Math.abs(c.amount) / maxContrib) * 50 + "%" }} />
                      </div>
                      <div className="amt" style={{ color: c.amount >= 0 ? "var(--pos)" : "var(--neg)" }}>
                        {signedInr(c.amount)}
                      </div>
                    </div>
                  ))}
                  {rec.contributions.length === 0 && <div className="sub">This home is close to a typical {subject.locality} home on every factor.</div>}
                </div>
                {rec.context.length > 0 && (
                  <div style={{ marginTop: 16, display: "grid", gap: 6 }}>
                    <h3>Property context ({pct(rec.contextPct)})</h3>
                    {rec.context.map((c) => (
                      <div key={c.id} className="small" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <span>
                          • {c.label}
                        </span>
                        <span className="sub">{c.source.startsWith("learning") ? "auto-applied learning" : "from your feedback"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* ---------------- location profile ---------------- */}
            <section className="card">
              <div className="card-h">
                <h2>Micro-location profile</h2>
                <span className="pill brand">Appeal {L.appealScore}/100</span>
              </div>
              <div className="card-b">
                <div className="loc-grid">
                  <Loc k="Best school within 2 km" v={`${L.schoolRating}/10`} sub={`${L.nearestSchoolKm} km away`} meter={L.schoolRating / 10} />
                  <Loc k="Road noise" v={`${L.roadNoiseDb} dB`} sub={L.streetType} tone={L.roadNoiseDb >= 65 ? "neg" : L.roadNoiseDb <= 52 ? "pos" : undefined} />
                  <Loc k="Flood risk" v={L.floodRisk} sub="KSNDMC / BBMP flood map" tone={L.floodRisk === "High" ? "neg" : L.floodRisk === "Medium" ? "warn" : "pos"} />
                  <Loc k="Shops & services ≤1 km" v={String(L.shopsWithin1km)} meter={Math.min(L.shopsWithin1km / 220, 1)} />
                  <Loc k="Parks ≤1 km" v={String(L.parksWithin1km)} sub={`nearest ${L.nearestParkM} m`} meter={Math.min(L.parksWithin1km / 6, 1)} />
                  <Loc k="Transit & commute" v={`Metro ${L.metroDistKm} km`} sub={`Tech hub ${L.techParkDistKm} km`} />
                </div>
              </div>
            </section>
          </div>

          {/* ---------------- comps table ---------------- */}
          <section className="card">
            <div className="card-h">
              <div>
                <h2>Comparable leases</h2>
                <div className="sub small">
                  {included.length} used of {rec.comps.length} shown · {rec.candidatesAvailable} candidates within 5 km / 18 months · click a row for the adjustment breakdown
                </div>
              </div>
              <button className="btn sm" disabled={busy} onClick={() => send("Add 2 more comps")}>
                + Add more comps
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>Use</th>
                    <th>#</th>
                    <th>Property</th>
                    <th className="r">Dist.</th>
                    <th>Leased</th>
                    <th className="r">Achieved rent</th>
                    <th className="r">Adjusted to this home</th>
                    <th>Similarity</th>
                    <th className="r">Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.comps.map((c) => (
                    <Fragment key={c.lease.id}>
                      <tr
                        className={"clickable " + (c.included ? "" : "excluded ") + (highlight === c.lease.id ? "hl" : "")}
                        onClick={() => setOpen((o) => (o === c.lease.id ? null : c.lease.id))}
                        onMouseEnter={() => setHighlight(c.lease.id)}
                        onMouseLeave={() => setHighlight(null)}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <button
                            className={"toggle " + (c.included ? "on" : "")}
                            aria-label={(c.included ? "Exclude" : "Include") + ` comp C${c.index}`}
                            disabled={busy}
                            onClick={() => send(c.included ? `Remove C${c.index}` : `Add back C${c.index}`)}
                          />
                        </td>
                        <td>
                          <span className="idx">C{c.index}</span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 560 }} className="strike">
                            {c.lease.title}
                          </div>
                          <div className="sub small">
                            {c.lease.bhk} BHK · {c.lease.sqft} sq ft · {c.lease.furnishing} · {c.lease.address}
                            {c.excludedReason && <div style={{ color: c.autoExcludedBy ? "var(--brand)" : "var(--warn)" }}>{c.excludedReason}</div>}
                          </div>
                        </td>
                        <td className="r num small">{c.distanceKm.toFixed(1)} km</td>
                        <td className="small num">
                          {new Date(c.lease.leaseDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                        </td>
                        <td className="r num">{inr(c.lease.rent)}</td>
                        <td className="r num" style={{ fontWeight: 620 }}>
                          {inr(Math.round(c.adjustedRent / 100) * 100)}
                          {c.rentOverridePct !== 0 && <div className="tiny" style={{ color: "var(--warn)" }}>you: {pct(c.rentOverridePct, 0)}</div>}
                        </td>
                        <td className="small num">
                          <span className="simbar">
                            <div style={{ width: c.similarity * 100 + "%" }} />
                          </span>
                          {Math.round(c.similarity * 100)}%
                        </td>
                        <td className="r small num">
                          {c.included ? (c.effectiveWeight * 100).toFixed(0) + "%" : "–"}
                          {c.weightMultiplier !== 1 && <div className="tiny" style={{ color: "var(--warn)" }}>×{c.weightMultiplier}</div>}
                        </td>
                      </tr>
                      {open === c.lease.id && <CompDetail c={c} busy={busy} send={send} />}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ---------------- learnings in play ---------------- */}
          <section className="card">
            <div className="card-h">
              <h2>Learnings applied to this property</h2>
              <Link href="/learnings" className="small">
                Manage learnings →
              </Link>
            </div>
            <div className="card-b">
              {rec.appliedLearnings.length ? (
                <div className="learn-list">
                  {rec.appliedLearnings.map((l) => (
                    <div className="learn-item" key={l.id}>
                      <span className="ic">L</span>
                      <span>{l.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="sub">
                  None yet. When you tell the copilot something that generalises (“parks matter a lot in HSR”, “don&apos;t use main-road comps”, approve a price…), it is stored and reused here
                  automatically.
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ---------------- copilot ---------------- */}
        <aside className="card chat">
          <div className="chat-h">
            <div className="av">AI</div>
            <div>
              <h2>Pricing copilot</h2>
              <div className="sub tiny">Ask questions · edit comps · give feedback in plain English</div>
            </div>
          </div>
          <div className="msgs" ref={msgsRef}>
            {messages.map((m, i) => (
              <div key={i} className={"msg " + m.role}>
                <RichText text={m.text} />
                {m.learned && (
                  <div className="learned">
                    <b>Learned</b>
                    {m.learned.map((l, j) => (
                      <div key={j}>• {l}</div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="typing">Updating recommendation…</div>}
          </div>
          {error && (
            <div className="error" style={{ margin: "0 16px 10px" }}>
              {error}
            </div>
          )}
          <div className="chips">
            {chips.map((c) => (
              <button key={c} className="chip" disabled={busy} onClick={() => send(c)}>
                {c}
              </button>
            ))}
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              rows={1}
              value={input}
              placeholder="e.g. “Drop the main road comps — this home is on a quiet lane”"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            <button className="btn primary" disabled={busy || !input.trim()}>
              Send
            </button>
          </form>
        </aside>
      </div>
    </main>
  );
}

function round500(n: number) {
  return Math.round(n / 500) * 500;
}

function Loc({ k, v, sub, meter, tone }: { k: string; v: string; sub?: string; meter?: number; tone?: "pos" | "neg" | "warn" }) {
  return (
    <div className="loc">
      <div className="k">{k}</div>
      <div className="v">{tone ? <span className={"pill " + tone}>{v}</span> : v}</div>
      {sub && <div className="sub tiny">{sub}</div>}
      {meter !== undefined && (
        <div className="meter">
          <div style={{ width: Math.max(0, Math.min(1, meter)) * 100 + "%" }} />
        </div>
      )}
    </div>
  );
}

function CompDetail({ c, busy, send }: { c: CompResult; busy: boolean; send: (t: string) => void }) {
  const adj = [...c.adjustments].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  return (
    <tr className="comp-detail">
      <td colSpan={9}>
        <div className="inner">
          <div>
            <h3 style={{ marginBottom: 8 }}>
              Adjustments: {inr(c.lease.rent)} → {inr(Math.round(c.adjustedRent / 100) * 100)}
            </h3>
            <div className="adj">
              {adj.map((a) => (
                <div className="row" key={a.factor}>
                  <span>{a.label}</span>
                  <span className="p" style={{ color: a.pct >= 0 ? "var(--pos)" : "var(--neg)" }}>
                    {pct(a.pct)}
                  </span>
                  <span className="sub">{a.detail}</span>
                </div>
              ))}
              {c.rentOverridePct !== 0 && (
                <div className="row">
                  <span>Your correction</span>
                  <span className="p" style={{ color: "var(--warn)" }}>
                    {pct(c.rentOverridePct)}
                  </span>
                  <span className="sub">from your feedback</span>
                </div>
              )}
            </div>
          </div>
          <div>
            <h3>Why it was picked</h3>
            <div className="reasons">
              {c.matchReasons.map((r) => (
                <span key={r} className="pill pos">
                  {r}
                </span>
              ))}
            </div>
            {c.mismatchReasons.length > 0 && (
              <>
                <h3 style={{ marginTop: 12 }}>Where it differs</h3>
                <div className="reasons">
                  {c.mismatchReasons.map((r) => (
                    <span key={r} className="pill warn">
                      {r}
                    </span>
                  ))}
                </div>
              </>
            )}
            <div className="sub small" style={{ marginTop: 10 }}>
              {c.lease.location.streetType} · {c.lease.location.roadNoiseDb} dB · school {c.lease.location.schoolRating} · flood {c.lease.location.floodRisk.toLowerCase()} · {c.lease.daysOnMarket} days on market
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
              <button className="btn sm" disabled={busy} onClick={() => send(`Tell me about C${c.index}`)}>
                Ask about C{c.index}
              </button>
              {c.included && (
                <>
                  <button className="btn sm" disabled={busy} onClick={() => send(`Trust C${c.index} more`)}>
                    Trust more
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => send(`Trust C${c.index} less`)}>
                    Trust less
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => send(`C${c.index} is overpriced by 5%`)}>
                    Overpriced
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => send(`C${c.index} is underpriced by 5%`)}>
                    Underpriced
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}
