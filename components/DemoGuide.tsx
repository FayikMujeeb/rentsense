"use client";
import type { ChatMessage } from "@/lib/types";

export interface DemoStep {
  key: string;
  title: string;
  hint: string;
  prompt: string;
  done: (intents: Set<string>) => boolean;
}

export const DEMO_STEPS: DemoStep[] = [
  { key: "ask", title: "Ask why", hint: "Get the reasoning behind the number", prompt: "Why this price?", done: (s) => s.has("question") },
  { key: "comp", title: "Edit the comps", hint: "Remove, add or re-weight a comparable", prompt: "Remove the least similar comp", done: (s) => ["remove_comps", "restore_comps", "add_comps", "weight_comps", "override_comp_rent", "ui_remove", "ui_add", "ui_weight", "ui_correct", "ui_restore"].some((k) => s.has(k)) },
  { key: "teach", title: "Teach a local factor", hint: "Feedback that is saved as a learning", prompt: "Road noise matters a lot here", done: (s) => s.has("factor_feedback") || s.has("context") },
  { key: "rate", title: "Correct the price", hint: "Rate it, or say how much and why", prompt: "Lower the price by 2%", done: (s) => s.has("ui_rate") || s.has("adjust_price") || s.has("set_price") },
  { key: "approve", title: "Approve", hint: "Calibrates future prices in this locality", prompt: "Approve", done: (s) => s.has("approve") },
];

/** Checklist that walks a first-time user (or a reviewer) through every capability, with one-click prompts. */
export default function DemoGuide({ messages, busy, onPrompt, onAutoplay, onClose, playing }: { messages: ChatMessage[]; busy: boolean; onPrompt: (p: string) => void; onAutoplay: () => void; onClose: () => void; playing: boolean }) {
  const intents = new Set(messages.map((m) => m.intent).filter(Boolean) as string[]);
  const doneCount = DEMO_STEPS.filter((s) => s.done(intents)).length;
  return (
    <section className="card guide">
      <div className="guide-h">
        <div>
          <h2>Try the full review loop</h2>
          <div className="sub small">
            {doneCount}/{DEMO_STEPS.length} done · click a step to run its example, or watch the whole thing
          </div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="btn sm primary" disabled={busy || playing} onClick={onAutoplay}>
            {playing ? "Playing…" : "▶ Auto-play demo"}
          </button>
          <button className="btn sm ghost" onClick={onClose} aria-label="Hide guide">
            Hide
          </button>
        </div>
      </div>
      <div className="guide-steps">
        {DEMO_STEPS.map((s, i) => {
          const done = s.done(intents);
          return (
            <button key={s.key} className={"gstep " + (done ? "done" : "")} disabled={busy || playing} onClick={() => onPrompt(s.prompt)}>
              <span className="gn">{done ? "✓" : i + 1}</span>
              <span>
                <b>{s.title}</b>
                <span className="sub tiny">{s.hint}</span>
                <span className="gp">“{s.prompt}”</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
