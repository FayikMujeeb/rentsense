# RentSense — AI-assisted rental pricing (prototype)

A pricing workbench for a large residential rental company. It combines property data, past leases and
micro-location data (schools, road noise, street type, flood risk, parks, shops, metro, commute) to pick the
most relevant comparable leases and recommend a fair monthly rent with a range, confidence and explanation.
Pricing analysts can ask questions, remove or re-weight comps, adjust the price and give feedback in plain
English. The price updates immediately, and feedback that generalises is stored as a reusable learning.

**Pages**

| Route | What it shows |
| --- | --- |
| `/` | Pricing queue: rule-based quote vs AI recommendation for each home |
| `/price/[id]` | Workbench: guided demo, recommendation + price feedback, map, factor drivers, editable comps (weight, correction, add from candidates), review timeline, copilot chat. Add `?demo=1` to auto-play the full review loop |
| `/learnings` | Stored learnings (with evidence, on/off), approvals, feedback log |
| `/approach` | Approach document: user journey, architecture, data sources, method, feedback loop, back-test, rollout |

**API (Next.js route handlers)**

| Endpoint | Body | Returns |
| --- | --- | --- |
| `POST /api/properties` | `{ store?, sessions? }` | Homes awaiting pricing with headline recommendations |
| `POST /api/recommend` | `{ subjectId, session?, store? }` | Full recommendation for a review state |
| `POST /api/chat` | `{ subjectId, message, session?, store? }` | Copilot reply, updated session, recommendation and learnings |
| `POST /api/action` | `{ subjectId, action, session?, store? }` | Same as chat, for UI actions: remove / restore / add comp, weight, rent correction, rate the price with a reason, change a learning's scope or switch it off |
| `POST /api/learnings` | `{ action: "list" \| "toggle" \| "reset", id?, store? }` | Learning store |

## How it works

- `lib/data.ts` — deterministic synthetic Bengaluru dataset (12 localities, 264 past leases, 6 homes to price).
- `lib/engine.ts` — candidate retrieval → similarity on structure + micro-location → per-factor hedonic
  adjustments + market trend → similarity-weighted blend → calibration, context premiums, confidence, explanations.
- `lib/copilot.ts` — rule-based natural-language layer (no external AI service): intents for explain, inspect,
  remove/restore/re-weight comps, teach factor importance, add context, adjust/set/approve price, what-if, undo.
- `lib/store.ts` — learning store kept in server memory and mirrored in the browser's localStorage, so it
  survives reloads and new serverless instances. Swap for a database in production.

All data is synthetic and generated for this prototype.

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build
```

## Deploy

Import the GitHub repository in Vercel (framework preset: Next.js, no environment variables needed).
