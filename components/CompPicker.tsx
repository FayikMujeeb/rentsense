"use client";
import { useMemo, useState } from "react";
import { inr } from "@/lib/client";
import type { PoolItem } from "@/lib/types";

/** Drawer listing the next-best candidate leases so the analyst can hand-pick extra comps. */
export default function CompPicker({ pool, bhk, busy, onAdd, onClose }: { pool: PoolItem[]; bhk: number; busy: boolean; onAdd: (p: PoolItem) => void; onClose: () => void }) {
  const [sameBhk, setSameBhk] = useState(false);
  const [maxKm, setMaxKm] = useState(5);
  const [q, setQ] = useState("");
  const rows = useMemo(
    () =>
      pool.filter(
        (p) => (!sameBhk || p.bhk === bhk) && p.distanceKm <= maxKm && (!q.trim() || `${p.title} ${p.address}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [pool, sameBhk, maxKm, q, bhk],
  );

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add comparable leases">
        <div className="card-h">
          <div>
            <h2>Add comparable leases</h2>
            <div className="sub small">Next-best matches within 5 km and 18 months, ranked by similarity</div>
          </div>
          <button className="btn sm ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="drawer-filters">
          <input placeholder="Search building or road" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="small">
            <input type="checkbox" checked={sameBhk} onChange={(e) => setSameBhk(e.target.checked)} /> Same BHK only
          </label>
          <label className="small">
            Within <b>{maxKm} km</b>
            <input type="range" min={1} max={5} step={0.5} value={maxKm} onChange={(e) => setMaxKm(Number(e.target.value))} />
          </label>
        </div>
        <div className="drawer-list">
          {rows.length === 0 && <div className="empty">No candidates match these filters.</div>}
          {rows.map((p) => (
            <div key={p.leaseId} className="pick">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 580 }}>{p.title}</div>
                <div className="sub small">
                  {p.bhk} BHK · {p.sqft} sq ft · {p.furnishing} · {p.address} · {p.distanceKm.toFixed(1)} km ·{" "}
                  {new Date(p.leaseDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                </div>
                {p.excludedBy && <div className="tiny" style={{ color: "var(--brand)", marginTop: 2 }}>Excluded by learning: {p.excludedBy}</div>}
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="num" style={{ fontWeight: 620 }}>{inr(p.rent)}</div>
                <div className="sub tiny">{Math.round(p.similarity * 100)}% match</div>
              </div>
              <button className="btn sm" disabled={busy} onClick={() => onAdd(p)}>
                Add
              </button>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
