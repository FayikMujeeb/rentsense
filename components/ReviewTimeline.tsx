"use client";
import { inr } from "@/lib/client";
import type { ChatMessage } from "@/lib/types";

/** Step chart + list of every change to the price during this review (from the conversation log). */
export default function ReviewTimeline({ messages, ruleBased }: { messages: ChatMessage[]; ruleBased: number }) {
  const points: { price: number; label: string }[] = [];
  messages.forEach((m, i) => {
    if (m.role !== "assistant") return;
    if (!points.length && m.price === undefined && m.priceChange) points.push({ price: m.priceChange.from, label: "Initial recommendation" });
    const price = m.price ?? m.priceChange?.to;
    if (price === undefined) return;
    if (!points.length || points[points.length - 1].price !== price) {
      const prev = messages[i - 1];
      points.push({ price, label: points.length === 0 ? "Initial recommendation" : prev?.role === "user" ? prev.text : "Update" });
    }
  });
  if (points.length < 2)
    return (
      <div className="sub small">
        No changes yet{points[0] ? ` — starting point ${inr(points[0].price)} (rule-based ${inr(ruleBased)})` : ""}. Every edit, question that changes the price, rating and approval will show up here.
      </div>
    );

  const W = 560;
  const H = 120;
  const pad = 26;
  const vals = [...points.map((p) => p.price), ruleBased];
  const lo = Math.min(...vals) * 0.985;
  const hi = Math.max(...vals) * 1.015;
  const x = (i: number) => pad + (points.length === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (points.length - 1));
  const y = (v: number) => H - 18 - ((v - lo) / (hi - lo || 1)) * (H - 36);
  let d = `M${x(0)},${y(points[0].price)}`;
  for (let i = 1; i < points.length; i++) d += ` H${x(i)} V${y(points[i].price)}`;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Price over the course of this review">
        <line x1={pad} x2={W - pad} y1={y(ruleBased)} y2={y(ruleBased)} stroke="#c2410c" strokeDasharray="4 4" strokeWidth={1} />
        <text x={W - pad} y={y(ruleBased) - 5} textAnchor="end" fontSize={10} fill="#c2410c">
          rule-based {inr(ruleBased)}
        </text>
        <path d={d} fill="none" stroke="#127a70" strokeWidth={2} />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.price)} r={4} fill="#fff" stroke="#127a70" strokeWidth={2}>
              <title>{`${p.label}: ${inr(p.price)}`}</title>
            </circle>
          </g>
        ))}
        <text x={x(0)} y={H - 3} fontSize={10} fill="#6b7484" textAnchor="start">
          start
        </text>
        <text x={x(points.length - 1)} y={H - 3} fontSize={10} fill="#6b7484" textAnchor="end">
          now
        </text>
      </svg>
      <ol className="timeline">
        {points
          .map((p, i) => ({ ...p, i, delta: i ? p.price - points[i - 1].price : 0 }))
          .reverse()
          .slice(0, 8)
          .map((p) => (
            <li key={p.i}>
              <span className="tl-label">{p.label}</span>
              <span className="num tl-price">
                {inr(p.price)}
                {p.delta !== 0 && <span style={{ color: p.delta > 0 ? "var(--pos)" : "var(--neg)" }}> ({p.delta > 0 ? "+" : "−"}{inr(Math.abs(p.delta))})</span>}
              </span>
            </li>
          ))}
      </ol>
    </div>
  );
}
