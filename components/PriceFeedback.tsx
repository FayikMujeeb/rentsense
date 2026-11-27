"use client";
import { useState } from "react";
import { inr } from "@/lib/client";
import type { ReviewAction } from "@/lib/types";

/** "How does this price look?" — one-click verdict, optional size and reason. Reasons become learnings. */
export default function PriceFeedback({ price, busy, onSubmit }: { price: number; busy: boolean; onSubmit: (a: ReviewAction, label: string) => void }) {
  const [verdict, setVerdict] = useState<"low" | "high" | null>(null);
  const [amt, setAmt] = useState(3);
  const [reason, setReason] = useState("");
  const target = verdict ? Math.round((price * (1 + (verdict === "high" ? -amt : amt) / 100)) / 500) * 500 : price;

  return (
    <div className="pf">
      <div className="pf-row">
        <span className="pf-q">How does this price look?</span>
        <div className="seg">
          <button className={verdict === "low" ? "on" : ""} disabled={busy} onClick={() => setVerdict(verdict === "low" ? null : "low")}>
            Too low
          </button>
          <button disabled={busy} onClick={() => (setVerdict(null), onSubmit({ type: "rate", verdict: "right" }, "👍 The price looks about right"))}>
            About right
          </button>
          <button className={verdict === "high" ? "on" : ""} disabled={busy} onClick={() => setVerdict(verdict === "high" ? null : "high")}>
            Too high
          </button>
        </div>
      </div>
      {verdict && (
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(
              { type: "rate", verdict, pct: amt / 100, reason: reason.trim() || undefined },
              `The price is too ${verdict} by ${amt}%${reason.trim() ? ` — ${reason.trim()}` : ""}`,
            );
            setVerdict(null);
            setReason("");
            setAmt(3);
          }}
        >
          <label className="small">
            By how much? <b className="num">{amt}%</b> → <b className="num">{inr(target)}</b>
            <input type="range" min={1} max={15} step={1} value={amt} onChange={(e) => setAmt(Number(e.target.value))} aria-label="Adjustment size in percent" />
          </label>
          <input
            className="pf-reason"
            placeholder="Why? e.g. “the road noise is worse than it looks”, “just renovated”, “park next door”"
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="pf-actions">
            <span className="sub tiny">A reason that names a factor or feature is saved as a learning for future properties.</span>
            <button className="btn sm primary" disabled={busy}>
              Apply feedback
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
