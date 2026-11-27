"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, inr, loadSessions, loadStore, pct, saveStore } from "@/lib/client";
import type { Store, Subject } from "@/lib/types";

type Row = Subject & { recommendedRent: number; confidence: string; low: number; high: number; approvedRent: number | null };

export default function Queue() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [meta, setMeta] = useState({ leaseCount: 0, localityCount: 0, learnings: 0 });
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ properties: Row[]; leaseCount: number; localityCount: number; store?: Store }>("/api/properties", { store: loadStore(), sessions: loadSessions() })
      .then((d) => {
        setRows(d.properties);
        const s = loadStore();
        setMeta({ leaseCount: d.leaseCount, localityCount: d.localityCount, learnings: s?.learnings.filter((l) => l.active).length ?? 0 });
        if (d.store) saveStore(d.store);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const gaps = rows?.map((r) => Math.abs(r.recommendedRent / r.ruleBasedRent - 1)) ?? [];
  const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const approved = rows?.filter((r) => r.approvedRent).length ?? 0;

  return (
    <main className="page">
      <div className="subject-h">
        <div>
          <h1>Pricing queue</h1>
          <div className="sub" style={{ marginTop: 4 }}>
            Homes coming up for lease. Each has a rule-based quote (today&apos;s method) and an AI recommendation built from comparable leases and micro-location data.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/approach" className="btn">
            How it works
          </Link>
          <Link href="/price/P-103?demo=1" className="btn primary">
            ▶ Watch a 30-second demo
          </Link>
        </div>
      </div>

      <div className="kpis" style={{ marginBottom: 16 }}>
        <div className="card kpi">
          <div className="label">Awaiting pricing</div>
          <div className="value num">{rows ? rows.length - approved : "–"}</div>
          <div className="foot">{approved} approved this session</div>
        </div>
        <div className="card kpi">
          <div className="label">Avg. gap vs rule-based quote</div>
          <div className="value num">{rows ? (avgGap * 100).toFixed(1) + "%" : "–"}</div>
          <div className="foot">where local factors change the price</div>
        </div>
        <div className="card kpi">
          <div className="label">Comparable leases indexed</div>
          <div className="value num">{meta.leaseCount || "–"}</div>
          <div className="foot">{meta.localityCount} Bengaluru localities, last 18 months</div>
        </div>
        <div className="card kpi">
          <div className="label">Active learnings</div>
          <div className="value num">{rows ? meta.learnings : "–"}</div>
          <div className="foot">
            <Link href="/learnings">from pricing-team feedback →</Link>
          </div>
        </div>
      </div>

      {error && <div className="error">Couldn&apos;t load properties: {error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Property</th>
                <th>Locality</th>
                <th>Config</th>
                <th>Micro-location</th>
                <th className="r">Rule-based</th>
                <th className="r">AI recommendation</th>
                <th className="r">Gap</th>
                <th>Confidence</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {!rows && !error && (
                <tr>
                  <td colSpan={10} className="empty">
                    Loading…
                  </td>
                </tr>
              )}
              {rows?.map((r) => {
                const shown = r.approvedRent ?? r.recommendedRent;
                const gap = shown / r.ruleBasedRent - 1;
                return (
                  <tr key={r.id} className="clickable" onClick={() => router.push(`/price/${r.id}`)}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.title}</div>
                      <div className="sub small">{r.address}</div>
                    </td>
                    <td>{r.locality}</td>
                    <td className="small">
                      {r.bhk} BHK · {r.sqft.toLocaleString("en-IN")} sq ft
                      <div className="sub">
                        {r.type} · {r.furnishing}
                      </div>
                    </td>
                    <td>
                      <div className="facts" style={{ marginTop: 0 }}>
                        <span className={"pill " + (r.location.schoolRating >= 8.5 ? "pos" : "")}>School {r.location.schoolRating}</span>
                        <span className={"pill " + (r.location.roadNoiseDb >= 65 ? "neg" : r.location.roadNoiseDb <= 50 ? "pos" : "")}>{r.location.roadNoiseDb} dB</span>
                        <span className={"pill " + (r.location.floodRisk === "High" ? "neg" : r.location.floodRisk === "Medium" ? "warn" : "")}>Flood {r.location.floodRisk.toLowerCase()}</span>
                      </div>
                    </td>
                    <td className="r num">{inr(r.ruleBasedRent)}</td>
                    <td className="r num" style={{ fontWeight: 650 }}>
                      {inr(shown)}
                      <div className="sub tiny" style={{ fontWeight: 400 }}>
                        {inr(r.low)}–{inr(r.high)}
                      </div>
                    </td>
                    <td className="r">
                      <span className={"pill " + (gap > 0.03 ? "pos" : gap < -0.03 ? "neg" : "")}>{pct(gap)}</span>
                    </td>
                    <td>
                      <span className={"pill " + (r.confidence === "High" ? "pos" : r.confidence === "Medium" ? "info" : "warn")}>{r.confidence}</span>
                    </td>
                    <td>{r.approvedRent ? <span className="pill pos">Approved</span> : <span className="pill">Needs review</span>}</td>
                    <td className="r">
                      <Link href={`/price/${r.id}`} className="btn sm primary" onClick={(e) => e.stopPropagation()}>
                        Review
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="sub small" style={{ marginTop: 12 }}>
        All properties, leases and location features are synthetic, generated for this prototype. See <Link href="/approach#data">data sources</Link> for the real feeds each field maps to.
      </p>
    </main>
  );
}
