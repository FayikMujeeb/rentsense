// Pricing copilot: a deterministic natural-language layer (no external LLM).
// It classifies a pricing user's message into an intent, resolves which comps / factors / amounts it refers to,
// applies the change to the review session, writes reusable learnings, and explains the result.

import { FACTOR_LABELS, FLOOD_LEVEL, candidatesFor, factorMultipliers, inr, recommend, ruleText, round500 } from "./engine";
import { uid } from "./store";
import type { CompResult, CompRule, FactorKey, Furnishing, LearnedRef, Learning, Recommendation, ReviewAction, SessionState, Store, StreetType, Subject } from "./types";

export interface CopilotResult {
  reply: string;
  chips: string[];
  learned: LearnedRef[];
  intent: string;
  session: SessionState;
  recommendation: Recommendation;
}

// ---------------- vocab ----------------
const FACTOR_PATTERNS: [FactorKey, RegExp][] = [
  ["school", /\bschool|education|cbse|icse|kids? (go|study)/],
  ["noise", /\bnois|loud|honk|traffic sound|decibel|\bdb\b/],
  ["flood", /\bflood|water ?logg|monsoon|inundat|lake overflow/],
  ["shops", /\bshop|retail|grocer|supermarket|market|convenience|malls?\b|restaurants?|cafes?|pubs?\b/],
  ["parks", /\bparks?\b|green ?space|greenery|garden|playground/],
  ["street", /street type|main road|arterial|\blanes?\b|cul[- ]de[- ]sac|which street|kind of street/],
  ["metro", /\bmetro|transit|public transport|train station/],
  ["commute", /commut|tech ?park|it ?park|office|itpl|\borr\b|outer ring|work ?place|employ/],
  ["age", /building age|old building|older building|newer|\bage\b|how old/],
  ["furnishing", /furnish/],
  ["floor", /\bfloors?\b|height|higher up/],
  ["amenities", /amenit|gym|pool|clubhouse|gated|community/],
  ["parking", /parking|car ?park/],
  ["appeal", /neighbou?rhood|vibe|appeal|safety|safe area|walkab/],
];

const STRONG_UP = /\b(a lot|lots|much|hugely|huge|really|significantly|massively|very|big time|strongly)\b/;
const DOWN = /(doesn'?t matter|does not matter|don'?t matter|do not matter|not (that |very |so )?important|not a big deal|matters? less|less important|less weight|lower weight|overweight|over-weight|overestimat|overvalu|over-?penali|too much weight|too strong|weaker|irrelevant|don'?t care|doesn'?t care|nobody cares|no one cares|minor|smaller effect|reduce|tone down|\bignore\b)/;
const STRONG_DOWN = /(at all|irrelevant|\bignore\b|nobody cares|no one cares|doesn'?t matter)/;
const UP = /(matters?|count|important|weigh|premium|valued|value|big deal|bigger|more|higher|underweight|under-weight|underestimat|undervalu|under-?penali|not enough|stronger|significant|care|pay (more|extra)|key|crucial|deal ?breaker|huge|penali[sz]e (it )?more)/;

const GLOBAL_SCOPE = /\b(always|everywhere|in general|generally|across|all (properties|homes|areas|localities)|any (property|home)|city[- ]?wide|whole city|all of bengaluru|all of bangalore)\b/;

const CONTEXT_RULES: { re: RegExp; label: string; pct: number; keyword: (m: string) => string }[] = [
  { re: /renovat|refurbish|remodel/, label: "Recently renovated", pct: 0.04, keyword: () => "renovat" },
  { re: /modular kitchen|new kitchen|kitchen (was |is )?(re)?(done|upgraded|new)/, label: "Upgraded modular kitchen", pct: 0.02, keyword: () => "kitchen" },
  { re: /lake[- ]?(view|facing)|park[- ]?(view|facing)|(great|nice|good|open|unobstructed) view/, label: "Open / lake view", pct: 0.03, keyword: (m) => (/lake/.test(m) ? "lake-facing" : "view") },
  { re: /corner (unit|flat|apartment|house)/, label: "Corner unit", pct: 0.01, keyword: () => "corner" },
  { re: /pet[- ]friendly|pets (are )?allowed/, label: "Pet friendly", pct: 0.01, keyword: () => "pet" },
  { re: /construction (site |work )?(next door|nearby|opposite|around|beside)|metro construction|being built (next|opposite)/, label: "Construction nearby", pct: -0.04, keyword: () => "construction" },
  { re: /water (shortage|problem|issue|scarcity|supply issue)|tanker water|depends on tankers?/, label: "Water supply issues", pct: -0.05, keyword: () => "water" },
  { re: /no lift|without (a )?lift|no elevator/, label: "No lift", pct: -0.03, keyword: () => "no lift" },
  { re: /power cuts?|no power backup/, label: "Frequent power cuts", pct: -0.02, keyword: () => "power cut" },
  { re: /drainage (was |has been |is )?(fixed|repaired|upgraded)|fixed (the )?drainage/, label: "Drainage fixed after flooding", pct: 0.015, keyword: () => "drainage" },
  { re: /(basement|parking|it) (got |was |has )?flooded|history of flooding|flooded (last|in)/, label: "History of flooding", pct: -0.03, keyword: () => "flooded" },
  { re: /east[- ]facing|vastu/, label: "East-facing / vastu compliant", pct: 0.01, keyword: () => "east-facing" },
];

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

// ---------------- helpers ----------------
const ref = (l: Learning): LearnedRef => ({ id: l.id, text: l.text, scope: l.scope, kind: l.kind });
const pct = (p: number, digits = 1) => (p >= 0 ? "+" : "−") + Math.abs(p * 100).toFixed(digits).replace(/\.0$/, "") + "%";
const signedInr = (n: number) => (n >= 0 ? "+" : "−") + inr(Math.abs(n));
const nowIso = () => new Date().toISOString();

function parsePercent(t: string): number | null {
  const m = t.match(/(\d+(?:\.\d+)?)\s*(%|percent|per cent|pc\b)/);
  return m ? parseFloat(m[1]) / 100 : null;
}

function parseMoney(t: string): number | null {
  // ₹45,000 | rs 2000 | 2k | 2.5k | 45 thousand | 45000 | 1.2 lakh
  const cleaned = t.replace(/\b(c|comp|comps|comparable|#)\s*-?\s*\d+/g, " ");
  const re = /(₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k\b|thousand|lakh|lac|l\b)?/g;
  let m: RegExpExecArray | null;
  let best: number | null = null;
  while ((m = re.exec(cleaned))) {
    if (!m[2]) continue;
    const after = cleaned.slice(m.index + m[0].length).trimStart();
    if (/^(%|percent|per cent|km|months?|yrs?|years?|bhk|sq|db|minutes?)/.test(after)) continue;
    let v = parseFloat(m[2].replace(/,/g, ""));
    const unit = m[3];
    if (unit === "k" || unit === "thousand") v *= 1000;
    else if (unit === "lakh" || unit === "lac" || unit === "l") v *= 100000;
    else if (!m[1] && v < 500) continue; // bare small numbers aren't rupee amounts
    best = v;
  }
  return best;
}

function compsByRef(t: string, rec: Recommendation): CompResult[] {
  const out = new Set<CompResult>();
  const byIndex = (i: number) => rec.comps.find((c) => c.index === i);
  const reList = /\b(?:c|comps?|comparables?|#)\s*-?\s*#?(\d{1,2})((?:\s*(?:,|and|&|or)\s*(?:c|#)?\s*\d{1,2})*)/g;
  let m: RegExpExecArray | null;
  while ((m = reList.exec(t))) {
    const nums = [m[1], ...(m[2].match(/\d{1,2}/g) ?? [])];
    nums.forEach((n) => {
      const c = byIndex(parseInt(n, 10));
      if (c) out.add(c);
    });
  }
  for (const [w, i] of Object.entries(ORDINALS)) {
    if (new RegExp(`\\b${w} (one|comp|comparable|property|listing|home|flat)`).test(t)) {
      const c = byIndex(i);
      if (c) out.add(c);
    }
  }
  if (/\blast (one|comp)\b/.test(t) && rec.comps.length) out.add(rec.comps[rec.comps.length - 1]);
  const inc = rec.comps.filter((c) => c.included);
  const pool = inc.length ? inc : rec.comps;
  const by = (f: (c: CompResult) => number, dir: 1 | -1) => [...pool].sort((a, b) => dir * (f(a) - f(b)))[0];
  if (pool.length) {
    if (/cheapest|lowest (rent|priced|price)|least expensive/.test(t)) out.add(by((c) => c.adjustedRent, 1));
    if (/most expensive|highest (rent|priced|price)|priciest|costliest/.test(t)) out.add(by((c) => c.adjustedRent, -1));
    if (/oldest (lease|one|comp|deal)|least recent/.test(t)) out.add(by((c) => c.monthsAgo, -1));
    if (/furthest|farthest|most distant/.test(t)) out.add(by((c) => c.distanceKm, -1));
    if (/least similar|weakest/.test(t)) out.add(by((c) => c.similarity, 1));
    if (/most similar|closest match|best (comp|match)|strongest comp/.test(t)) out.add(by((c) => c.similarity, -1));
  }
  // by building / road name
  for (const c of rec.comps) {
    const building = c.lease.title.split(",").slice(1).join(",").trim().toLowerCase();
    const road = c.lease.address.split(",")[0].trim().toLowerCase();
    if (building.length > 4 && t.includes(building)) out.add(c);
    if (road.length > 5 && t.includes(road) && !t.includes(c.lease.locality.toLowerCase() + " ")) out.add(c);
    if (t.includes(c.lease.id.toLowerCase())) out.add(c);
  }
  return [...out].sort((a, b) => a.index - b.index);
}

interface Filter {
  label: string;
  test: (c: CompResult) => boolean;
  rule?: CompRule;
}

function parseFilters(t: string, subject: Subject, rec: Recommendation): Filter[] {
  const f: Filter[] = [];
  if (/main[- ]?road/.test(t)) f.push({ label: "on a main road", test: (c) => c.lease.location.streetType === "Main road", rule: { type: "exclude_street", value: "Main road" as StreetType } });
  if (/arterial/.test(t)) f.push({ label: "on an arterial road", test: (c) => c.lease.location.streetType === "Arterial road", rule: { type: "exclude_street", value: "Arterial road" as StreetType } });
  if (/flood/.test(t)) {
    if (/high[- ]flood|flood[- ]prone|high (flood )?risk/.test(t))
      f.push({ label: "in high flood-risk zones", test: (c) => c.lease.location.floodRisk === "High", rule: subject.location.floodRisk !== "High" ? { type: "exclude_flood_mismatch" } : undefined });
    else
      f.push({ label: "in a different flood-risk band", test: (c) => c.lease.location.floodRisk !== subject.location.floodRisk, rule: { type: "exclude_flood_mismatch" } });
  }
  const furn: [RegExp, Furnishing][] = [
    [/unfurnished/, "Unfurnished"],
    [/semi[- ]?furnished/, "Semi-furnished"],
    [/(fully[- ]?|\b)furnished/, "Fully furnished"],
  ];
  for (const [re, val] of furn) {
    if (re.test(t)) {
      f.push({ label: `${val.toLowerCase()}`, test: (c) => c.lease.furnishing === val, rule: subject.furnishing !== val ? { type: "exclude_furnishing", value: val } : undefined });
      break;
    }
  }
  const months = t.match(/(?:older than|more than|over|beyond)\s*(\d{1,2})\s*months?/) ?? t.match(/(\d{1,2})\s*months? (?:old|ago) or (?:more|older)/);
  if (months) {
    const n = parseInt(months[1], 10);
    f.push({ label: `leased more than ${n} months ago`, test: (c) => c.monthsAgo > n, rule: { type: "max_age_months", value: n } });
  } else if (/\b(old|stale|dated|outdated) (leases|comps|deals|ones|data)\b/.test(t)) {
    f.push({ label: "leased more than 12 months ago", test: (c) => c.monthsAgo > 12, rule: { type: "max_age_months", value: 12 } });
  }
  const km = t.match(/(?:further than|farther than|more than|over|beyond)\s*(\d+(?:\.\d+)?)\s*km/);
  if (km) {
    const n = parseFloat(km[1]);
    f.push({ label: `more than ${n} km away`, test: (c) => c.distanceKm > n, rule: { type: "max_distance_km", value: n } });
  } else if (/\b(far away|too far|distant) (ones|comps)?/.test(t) || /\bfar (ones|comps)\b/.test(t)) {
    f.push({ label: "more than 2.5 km away", test: (c) => c.distanceKm > 2.5, rule: { type: "max_distance_km", value: 2.5 } });
  }
  if (/(different|other|mismatch(ed)?|wrong) (bhk|bedroom|number of bedrooms)|not the same (bhk|bedrooms)/.test(t))
    f.push({ label: `not ${subject.bhk} BHK`, test: (c) => c.lease.bhk !== subject.bhk, rule: { type: "exclude_bhk_mismatch" } });
  else {
    const b = t.match(/\b(\d)\s*-?\s*bhk/);
    if (b) f.push({ label: `${b[1]} BHK`, test: (c) => c.lease.bhk === parseInt(b[1], 10), rule: parseInt(b[1], 10) !== subject.bhk ? { type: "exclude_bhk_mismatch" } : undefined });
  }
  for (const loc of new Set(rec.comps.map((c) => c.lease.locality))) {
    if (t.includes(loc.toLowerCase()) && loc !== subject.locality) f.push({ label: `in ${loc}`, test: (c) => c.lease.locality === loc });
  }
  if (/noisy|loud/.test(t)) f.push({ label: "noisy (65 dB+)", test: (c) => c.lease.location.roadNoiseDb >= 65 });
  const sim = t.match(/(?:below|under|less than)\s*(\d{2})\s*%?\s*(?:similar|similarity|match)/) ?? t.match(/(?:similarity|match)\s*(?:below|under|less than)\s*(\d{2})/);
  if (sim) f.push({ label: `below ${sim[1]}% similarity`, test: (c) => c.similarity * 100 < parseInt(sim[1], 10) });
  else if (/low[- ]similarity|weak (comps|matches)|poor match/.test(t)) f.push({ label: "below 60% similarity", test: (c) => c.similarity < 0.6 });
  if (/\bvillas?\b/.test(t)) f.push({ label: "villas", test: (c) => c.lease.type === "Villa" });
  if (/independent (floor|house)s?/.test(t)) f.push({ label: "independent floors", test: (c) => c.lease.type === "Independent floor" });
  return f;
}

function snapshot(s: SessionState): SessionState {
  const { history, ...rest } = s;
  const copy: SessionState = JSON.parse(JSON.stringify({ ...rest, history: [] }));
  copy.history = [...history, JSON.stringify(rest)].slice(-25);
  return copy;
}

function upsertLearning(store: Store, match: (l: Learning) => boolean, create: () => Learning, update: (l: Learning) => void): Learning {
  const existing = store.learnings.find(match);
  if (existing) {
    update(existing);
    existing.updatedAt = nowIso();
    existing.active = true;
    return existing;
  }
  const l = create();
  store.learnings.push(l);
  return l;
}

function factorLearning(store: Store, factor: FactorKey, factorMult: number, scope: string, evidence: string): Learning {
  return upsertLearning(
    store,
    (l) => l.kind === "factor_weight" && l.factor === factor && l.scope === scope,
    () => ({
      id: uid("LRN"),
      kind: "factor_weight",
      scope,
      factor,
      multiplier: factorMult,
      text: factorText(factor, factorMult, scope),
      evidence: [evidence],
      timesApplied: 0,
      active: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }),
    (l) => {
      l.multiplier = Math.max(0.2, Math.min(3, (l.multiplier ?? 1) * factorMult));
      l.text = factorText(factor, l.multiplier, scope);
      l.evidence = [...l.evidence, evidence].slice(-10);
    },
  );
}

function factorText(f: FactorKey, mult: number, scope: string) {
  const where = scope === "All Bengaluru" ? "across Bengaluru" : `in ${scope}`;
  return `${FACTOR_LABELS[f]} matters ${mult >= 1 ? "more" : "less"} ${where} (weight ×${mult.toFixed(2)})`;
}

function logFeedback(store: Store, subject: Subject, message: string, intent: string, effect: string, before: number, after: number) {
  store.feedback.push({ id: uid("FB"), at: nowIso(), subjectId: subject.id, subjectTitle: subject.title, locality: subject.locality, message, intent, effect, priceBefore: before, priceAfter: after });
  if (store.feedback.length > 300) store.feedback.splice(0, store.feedback.length - 300);
}

function compLine(c: CompResult) {
  return `C${c.index} ${c.lease.title} (${c.lease.bhk} BHK, ${inr(c.lease.rent)} → ${inr(round500(c.adjustedRent))} adjusted, ${Math.round(c.similarity * 100)}% match)`;
}

function topDrivers(rec: Recommendation, n = 3) {
  return rec.contributions
    .slice(0, n)
    .map((c) => `${c.label} ${signedInr(c.amount)}`)
    .join(", ");
}

const DEFAULT_CHIPS = ["Why this price?", "Remove main road comps", "School quality matters more here", "Increase price by 3%"];

// ---------------- main ----------------
export function handleMessage(subject: Subject, session0: SessionState, store: Store, rawMessage: string): CopilotResult {
  const message = rawMessage.trim().slice(0, 500);
  const t = message.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
  const before = recommend(subject, session0, store);
  let session = session0;
  const learned: LearnedRef[] = [];
  let chips: string[] = [];
  let intent = "unknown";
  let reply = "";
  const scope = GLOBAL_SCOPE.test(t) ? "All Bengaluru" : subject.locality;
  const refs = compsByRef(t, before);
  const isQuestion = /^(why|what|how|which|who|where|when|is|are|does|do|did|can you explain|could you explain|explain|tell me|show me|walk me|give me|compare)\b/.test(t) || t.endsWith("?");

  const finish = (): CopilotResult => {
    const after = recommend(subject, session, store);
    const effect = after.finalRent !== before.finalRent ? `${inr(before.finalRent)} → ${inr(after.finalRent)}` : learned.length ? "Learning stored" : "No price change";
    logFeedback(store, subject, message, intent, effect, before.finalRent, after.finalRent);
    if (after.finalRent !== before.finalRent && !/→/.test(reply.split("\n")[0])) {
      reply += `\n\nRecommended rent: ${inr(before.finalRent)} → **${inr(after.finalRent)}** (range ${inr(after.low)}–${inr(after.high)}, ${after.confidenceLabel.toLowerCase()} confidence).`;
    }
    return { reply: reply.trim(), chips: chips.length ? chips : DEFAULT_CHIPS, learned, intent, session, recommendation: after };
  };

  // ---- help ----
  if (!t || /^(help|\?|what can you do|commands|how do i use|how does this work)/.test(t)) {
    intent = "help";
    reply =
      "I can review this price with you. Try:\n" +
      "• **Ask**: “Why this price?”, “Tell me about C2”, “How much is flood risk costing?”, “What if it were fully furnished?”\n" +
      "• **Edit comps**: “Remove C3”, “Drop the main road ones”, “Exclude leases older than 12 months”, “Add back C3”, “Add more comps”\n" +
      "• **Weight comps**: “Trust C1 more”, “C4 is overpriced by 8%”\n" +
      "• **Teach me**: “School quality matters a lot here”, “Road noise doesn't matter much in Whitefield”, “It was just renovated”\n" +
      "• **Price**: “Increase by 3%”, “Set price to ₹52,000”, “Approve”\n" +
      "Anything that generalises is saved as a learning and reused on future properties.";
    return finish();
  }

  // ---- undo / reset ----
  if (/^(undo|revert|go back|take that back)\b/.test(t)) {
    intent = "undo";
    const prev = session.history[session.history.length - 1];
    if (!prev) {
      reply = "There's nothing to undo yet.";
    } else {
      const restored = JSON.parse(prev) as SessionState;
      restored.history = session.history.slice(0, -1);
      session = restored;
      reply = "Undone — I've restored the previous version of this review. (Learnings already saved stay on the Learnings page, where you can switch them off.)";
    }
    return finish();
  }
  if (/^(reset|start over|clear everything|reset (the )?review)\b/.test(t)) {
    intent = "reset";
    session = { ...snapshot(session), excluded: {}, forceIncluded: [], extraComps: [], weights: {}, rentOverrides: {}, context: [], userAdjustPct: 0, userAdjustAbs: 0, userSetPrice: null, approved: undefined };
    reply = "Review reset to the model's original comps and price. Stored learnings still apply.";
    return finish();
  }
  if (/(clear|remove|reset|undo|drop) (my |the |all )?(manual )?(price )?(adjustments?|overrides?|changes to the price)/.test(t)) {
    intent = "clear_price_adjustments";
    session = { ...snapshot(session), userAdjustPct: 0, userAdjustAbs: 0, userSetPrice: null };
    reply = "Cleared your manual price adjustments — back to the model price.";
    return finish();
  }

  // ---- approve ----
  if (/^(approve|accept|finali[sz]e|lock (it )?in|looks good|lgtm|go ahead|publish|confirm|sounds good|ship it|go with)\b/.test(t) || /\b(approve|finali[sz]e) (it|this|the price)\b/.test(t)) {
    intent = "approve";
    const money = parseMoney(t);
    session = snapshot(session);
    if (money && money >= 3000) session.userSetPrice = round500(money);
    const rec = recommend(subject, session, store);
    session.approved = { rent: rec.finalRent, at: nowIso(), note: message };
    const base = rec.modelRent * (1 + rec.contextPct);
    store.approvals.push({ subjectId: subject.id, locality: subject.locality, modelRent: base, finalRent: rec.finalRent, at: nowIso() });
    // bump usage counts of learnings that shaped this price
    rec.appliedLearnings.forEach((a) => {
      const l = store.learnings.find((x) => x.id === a.id);
      if (l) l.timesApplied += 1;
    });
    // calibration learning for the locality
    const locApprovals = store.approvals.filter((a) => a.locality === subject.locality);
    const meanGap = locApprovals.reduce((a, x) => a + (x.finalRent / x.modelRent - 1), 0) / locApprovals.length;
    const calPct = Math.max(-0.05, Math.min(0.05, meanGap * 0.5));
    reply = `Approved at **${inr(rec.finalRent)}**/month for ${subject.title}. `;
    if (Math.abs(meanGap) >= 0.005) {
      const l = upsertLearning(
        store,
        (x) => x.kind === "calibration" && x.scope === subject.locality,
        () => ({ id: uid("LRN"), kind: "calibration", scope: subject.locality, pct: calPct, text: "", evidence: [], timesApplied: 0, active: true, createdAt: nowIso(), updatedAt: nowIso() }),
        (x) => {
          x.pct = calPct;
        },
      );
      l.text = `Approved prices in ${subject.locality} run ${pct(meanGap)} vs the model (${locApprovals.length} approval${locApprovals.length > 1 ? "s" : ""}) → nudge future ${subject.locality} recommendations ${pct(calPct)}`;
      l.evidence = [...l.evidence, `${subject.title}: model ${inr(base)} → approved ${inr(rec.finalRent)}`].slice(-10);
      learned.push(ref(l));
      reply += `You landed ${pct(rec.finalRent / base - 1)} vs the model, so I've updated the ${subject.locality} calibration — future recommendations there will start ${pct(calPct)} closer to how your team actually prices.`;
    } else {
      reply += "You agreed with the model within 0.5%, so no calibration change was needed.";
    }
    chips = ["What have you learned?", "Undo"];
    return finish();
  }

  // ---- add more comps ----
  if (/(add|show|bring in|pull in|find|include|get) (a few |some |\d )?(more|another|extra|additional) (comps|comparables|ones|properties|leases|comp)|widen (the )?search|more comps/.test(t)) {
    intent = "add_comps";
    const { m } = factorMultipliers(store, subject.locality);
    const shown = new Set(before.comps.map((c) => c.lease.id));
    const nMatch = t.match(/(\d) (more|extra|additional)/);
    const n = nMatch ? Math.min(5, parseInt(nMatch[1], 10)) : 2;
    const next = candidatesFor(subject, store, m).filter((c) => !shown.has(c.lease.id) && !c.ruleBy).slice(0, n);
    if (!next.length) {
      reply = "There are no more candidate leases within 5 km and 18 months that pass your rules.";
    } else {
      session = snapshot(session);
      session.extraComps = [...session.extraComps, ...next.map((c) => c.lease.id)];
      reply = `Added the next ${next.length} best match${next.length > 1 ? "es" : ""}: ${next.map((c) => `${c.lease.title} (${Math.round(c.sim * 100)}% match)`).join("; ")}.`;
    }
    return finish();
  }

  // ---- price: set / adjust (checked before comp removal so "drop the price by 5%" isn't a comp removal) ----
  const mentionsPrice = /\b(price|rent|quote|recommendation|number|it|asking)\b/.test(t);
  const p = parsePercent(t);
  const money = parseMoney(t);
  if (!refs.length) {
    const setM = /(set|make|list|put|change|fix|price)\b.*\b(to|at|=)\s*(₹|rs\.?|inr)?\s*\d/.test(t) || /(should be|go for|list it at|quote)\s*(₹|rs\.?|inr)?\s*\d/.test(t);
    if (setM && money && money >= 3000 && !p) {
      intent = "set_price";
      session = snapshot(session);
      session.userSetPrice = round500(money);
      const diff = session.userSetPrice / before.modelRent - 1;
      reply = `Set the price to **${inr(session.userSetPrice)}** (${pct(diff)} vs the model's ${inr(before.modelRent)}).`;
      if (Math.abs(diff) > 0.08) reply += ` That's well outside the comps-based range — tell me what the comps are missing (e.g. “it was just renovated” or “school quality matters more here”) so I can learn it.`;
      chips = ["Why this price?", "Approve", "Clear my price adjustments"];
      return finish();
    }
    const upVerb = /\b(increase|raise|bump|up|push|add|higher|hike|more)\b/.test(t);
    const downVerb = /\b(decrease|reduce|lower|cut|drop|down|less|knock|trim|discount)\b/.test(t);
    const tooHigh = /too (high|expensive|steep|much)|on the high side|overpriced|over-priced|high by|aggressive/.test(t);
    const tooLow = /too (low|cheap)|on the low side|underpriced|under-priced|low by|leaving money/.test(t);
    if ((p || (money && money < 30000)) && (upVerb || downVerb || tooHigh || tooLow) && (mentionsPrice || /^(increase|raise|bump|decrease|reduce|lower|cut|drop|knock|trim|add|push)\b/.test(t) || tooHigh || tooLow)) {
      intent = "adjust_price";
      const dir = tooHigh || (downVerb && !upVerb) ? -1 : 1;
      session = snapshot(session);
      if (p) session.userAdjustPct = session.userAdjustPct + dir * p;
      else if (money) session.userAdjustAbs = session.userAdjustAbs + dir * money;
      reply = `Done — ${dir > 0 ? "raised" : "lowered"} the price by ${p ? (p * 100).toFixed(1).replace(/\.0$/, "") + "%" : inr(money!)}.`;
      reply += " If there's a reason the comps miss (noise, schools, a renovation…), tell me and I'll store it so future properties get it automatically.";
      chips = ["Approve", "Undo", "It was just renovated", "Why this price?"];
      return finish();
    }
    if ((tooHigh || tooLow) && !p && !money) {
      intent = "price_feels_off";
      const dir = tooHigh ? "high" : "low";
      const drivers = before.contributions.filter((c) => (tooHigh ? c.amount > 0 : c.amount < 0)).slice(0, 3);
      const extreme = [...before.comps.filter((c) => c.included)].sort((a, b) => (tooHigh ? b.adjustedRent - a.adjustedRent : a.adjustedRent - b.adjustedRent))[0];
      reply = `Here's what's pushing it ${dir}: ${drivers.length ? drivers.map((d) => `${d.label} (${signedInr(d.amount)})`).join(", ") : "no single factor stands out"}.`;
      if (extreme) reply += ` The ${tooHigh ? "highest" : "lowest"} comp is ${compLine(extreme)}.`;
      reply += ` You can remove that comp, tell me a factor is over/under-weighted, or give me a number (e.g. “${tooHigh ? "lower" : "raise"} by 4%”).`;
      chips = extreme ? [`Remove C${extreme.index}`, tooHigh ? "Lower by 4%" : "Raise by 4%", drivers[0] ? `${drivers[0].label} matters less here` : "Why this price?"] : [];
      return finish();
    }
  }

  // ---- remove comps ----
  const removeVerb = /\b(remove|drop|exclude|delete|discard|take out|get rid of|kick out|don'?t use|do not use|throw out|scrap|eliminate)\b/.test(t);
  const ignoreVerb = /\bignore\b/.test(t);
  const compNoun = /\b(comps?|comparables?|ones?|properties|homes|flats|listings|leases|those|them|anything|any|all|everything)\b/.test(t);
  const filters = parseFilters(t, subject, before);
  const restoreVerb = /\b(add back|put back|bring back|restore|re-?include|include|reinstate|undo removal|use .* again|unexclude)\b/.test(t);
  const outlierWords = /(distress|outlier|anomal|not (a )?(good |valid |fair )?comp|bad comp|not comparable|irrelevant comp|weird|special deal|corporate lease|related party)/.test(t);

  if (!restoreVerb && ((removeVerb && (refs.length || filters.length)) || (ignoreVerb && (refs.length || (filters.length && compNoun))) || (outlierWords && refs.length))) {
    intent = "remove_comps";
    let targets: CompResult[] = refs;
    let filterUsed: Filter | undefined;
    if (!targets.length && filters.length) {
      filterUsed = filters[0];
      targets = before.comps.filter((c) => filters.every((f) => f.test(c)));
    }
    const toRemove = targets.filter((c) => c.included);
    if (!toRemove.length) {
      reply = targets.length ? `Those comps (${targets.map((c) => "C" + c.index).join(", ")}) are already excluded.` : `None of the current comps are ${filters.map((f) => f.label).join(" and ")}, so nothing changed.`;
      if (filterUsed?.rule) {
        const l = ruleLearning(store, filterUsed.rule, scope, message);
        learned.push(ref(l));
        reply += ` I've still saved the rule “${l.text}” for future ${scope === "All Bengaluru" ? "pricing" : scope + " pricing"}.`;
      }
      return finish();
    }
    session = snapshot(session);
    const reason = filterUsed ? `You removed comps ${filterUsed.label}` : outlierWords ? `Flagged as an outlier: “${message}”` : `Removed by you: “${message}”`;
    toRemove.forEach((c) => {
      session.excluded[c.lease.id] = reason;
      session.extraComps = session.extraComps.filter((x) => x !== c.lease.id);
      session.forceIncluded = session.forceIncluded.filter((x) => x !== c.lease.id);
    });
    reply = `Removed ${toRemove.map((c) => "C" + c.index).join(", ")} (${toRemove.length === 1 ? toRemove[0].lease.title : toRemove.length + " comps"}).`;
    if (filterUsed?.rule) {
      const l = ruleLearning(store, filterUsed.rule, scope, message);
      learned.push(ref(l));
      reply += ` I'll remember this: “${l.text}” — it will be applied automatically ${scope === "All Bengaluru" ? "everywhere" : "to future " + scope + " properties"}.`;
      if (filterUsed.rule.type === "exclude_street" && subject.location.streetType === filterUsed.rule.value)
        reply += ` (This home is itself on a ${String(filterUsed.rule.value).toLowerCase()}, so the stored rule only kicks in for homes that aren't.)`;
    } else if (!filterUsed) {
      const mismatch = toRemove.flatMap((c) => c.mismatchReasons).slice(0, 2);
      if (mismatch.length) reply += ` For context, they differed on: ${mismatch.join("; ")}.`;
    }
    const afterRec = recommend(subject, session, store);
    const left = afterRec.comps.filter((c) => c.included).length;
    if (left < 4) reply += ` Only ${left} comp${left === 1 ? "" : "s"} remain${left === 1 ? "s" : ""} — say “add more comps” to widen the set.`;
    else if (filterUsed?.rule && afterRec.comps.some((c) => c.autoExcludedBy)) reply += ` I've back-filled the set with the next best comps that pass the rule, so ${left} are in use.`;
    chips = ["Undo", "Add more comps", "Why this price?"];
    return finish();
  }

  // ---- restore comps ----
  if (restoreVerb && (refs.length || filters.length || /\ball\b|everything|every comp/.test(t))) {
    intent = "restore_comps";
    let targets = refs;
    if (!targets.length && filters.length) targets = before.comps.filter((c) => filters.every((f) => f.test(c)));
    if (!targets.length) targets = before.comps.filter((c) => !c.included);
    const toRestore = targets.filter((c) => !c.included);
    if (!toRestore.length) {
      reply = "Those comps are already included.";
      return finish();
    }
    session = snapshot(session);
    toRestore.forEach((c) => {
      delete session.excluded[c.lease.id];
      if (c.autoExcludedBy && !session.forceIncluded.includes(c.lease.id)) session.forceIncluded.push(c.lease.id);
    });
    const overridden = toRestore.filter((c) => c.autoExcludedBy);
    reply = `Added back ${toRestore.map((c) => "C" + c.index).join(", ")}.`;
    if (overridden.length) reply += ` ${overridden.length === 1 ? "It was" : "They were"} excluded by a stored learning; I've overridden it for this property only. If the rule is wrong in general, switch it off on the Learnings page.`;
    chips = ["Undo", "Why this price?"];
    return finish();
  }

  // ---- comp weight / rent override ----
  if (refs.length && !isQuestion) {
    const over = /(overpriced|over-priced|too high|inflated|above market|premium deal|overstated|high)/.test(t);
    const under = /(underpriced|under-priced|too low|cheap|below market|discounted|understated|low)/.test(t);
    const moreW = /(trust|rely on|weight|weigh|count|prioriti[sz]e|focus on|use)\b.*\b(more|heavier|higher)|more weight|best (comp|match)|very similar|most relevant|spot on|perfect comp|really similar|upweight/.test(t);
    const lessW = /(trust|rely on|weight|weigh|count)\b.*\b(less|lighter|lower)|less weight|downweight|not very similar|less relevant|less similar/.test(t);
    if (moreW || lessW) {
      intent = "weight_comps";
      session = snapshot(session);
      const f = moreW ? (STRONG_UP.test(t) ? 3 : 2) : 0.5;
      refs.forEach((c) => (session.weights[c.lease.id] = Math.max(0.25, Math.min(4, (session.weights[c.lease.id] ?? 1) * f))));
      reply = `${moreW ? "Increased" : "Reduced"} the weight of ${refs.map((c) => "C" + c.index).join(", ")} (×${f}).`;
      chips = ["Undo", "Why this price?"];
      return finish();
    }
    if (over || under) {
      intent = "override_comp_rent";
      const amt = p ?? 0.05;
      session = snapshot(session);
      refs.forEach((c) => (session.rentOverrides[c.lease.id] = (over ? -1 : 1) * amt));
      reply = `Noted — treating ${refs.map((c) => "C" + c.index).join(", ")} as ${over ? "overpriced" : "underpriced"} by ${(amt * 100).toFixed(0)}% and correcting ${refs.length > 1 ? "their" : "its"} adjusted rent ${over ? "down" : "up"}.`;
      if (!p) reply += " (I assumed 5% — say e.g. “C2 is overpriced by 10%” to be precise.)";
      chips = ["Undo", "Why this price?"];
      return finish();
    }
  }

  // ---- what-if ----
  const wi = t.match(/what if|what would|how much (more|less)? ?if|suppose|imagine/);
  if (wi) {
    intent = "what_if";
    const alt: Subject = JSON.parse(JSON.stringify(subject));
    let change = "";
    if (/fully[- ]?furnished|furnish it|furnished/.test(t) && !/unfurnished|semi/.test(t)) {
      alt.furnishing = "Fully furnished";
      change = "fully furnished";
    } else if (/semi[- ]?furnished/.test(t)) {
      alt.furnishing = "Semi-furnished";
      change = "semi-furnished";
    } else if (/unfurnished/.test(t)) {
      alt.furnishing = "Unfurnished";
      change = "unfurnished";
    } else if (/parking/.test(t)) {
      const n = t.match(/(\d) parking/);
      alt.parking = n ? parseInt(n[1], 10) : subject.parking + 1;
      change = `${alt.parking} parking slot${alt.parking === 1 ? "" : "s"}`;
    } else if (/flood/.test(t)) {
      alt.location.floodRisk = "Low";
      change = "in a low flood-risk zone";
    } else if (/quiet|less nois|no noise|lane/.test(t)) {
      alt.location.roadNoiseDb = 50;
      alt.location.streetType = "Quiet lane";
      change = "on a quiet lane (50 dB)";
    }
    if (!change) {
      reply = "I can run what-ifs on furnishing, parking, flood risk or road noise — e.g. “What if it were fully furnished?”";
      chips = ["What if it were fully furnished?", "What if it had 2 parking slots?", "What if it were on a quiet lane?"];
      return finish();
    }
    const altRec = recommend(alt, session, store);
    const d = altRec.finalRent - before.finalRent;
    reply = `If it were ${change}, I'd recommend **${inr(altRec.finalRent)}** (${signedInr(d)}, ${pct(altRec.finalRent / before.finalRent - 1)} vs today's ${inr(before.finalRent)}). Nothing has been changed — this is just a scenario.`;
    chips = ["Why this price?", "Approve"];
    return finish();
  }

  // ---- factor feedback (teach the model) ----
  const factorHits = FACTOR_PATTERNS.filter(([, re]) => re.test(t)).map(([f]) => f);
  const directive = DOWN.test(t) || UP.test(t);
  const shouldQ = /^(should|shouldn'?t|doesn'?t|isn'?t)\b/.test(t);
  if (factorHits.length && directive && (!isQuestion || shouldQ) && !/\bwhy\b|how much/.test(t)) {
    intent = "factor_feedback";
    const down = DOWN.test(t);
    const strong = down ? STRONG_DOWN.test(t) : STRONG_UP.test(t);
    const fm = down ? (strong ? 0.4 : 0.7) : strong ? 1.6 : 1.3;
    const unique = [...new Set(factorHits)].filter((f) => !(f === "street" && factorHits.includes("noise") && !/street|lane/.test(t))).slice(0, 2);
    const priceBefore = before.finalRent;
    for (const f of unique) {
      const l = factorLearning(store, f, fm, scope, `${subject.title}: “${message}”`);
      learned.push(ref(l));
    }
    const after = recommend(subject, session, store);
    const names = unique.map((f) => FACTOR_LABELS[f].toLowerCase()).join(" and ");
    reply = `Got it — ${names} now carr${unique.length > 1 ? "y" : "ies"} ${down ? "less" : "more"} weight ${scope === "All Bengaluru" ? "across Bengaluru" : "in " + scope}. That changes both which comps rank as most similar and how much each comp is adjusted.`;
    const contrib = after.contributions.filter((c) => unique.includes(c.factor));
    if (contrib.length) reply += ` For this home: ${contrib.map((c) => `${c.label} ${signedInr(c.amount)}`).join(", ")}.`;
    if (after.finalRent === priceBefore) reply += " The price didn't move because this home and its comps are similar on that factor.";
    reply += ` Saved as a learning for future ${scope === "All Bengaluru" ? "properties" : scope + " properties"}.`;
    chips = ["Why this price?", "What have you learned?", "Undo"];
    return finish();
  }

  // ---- property context (premiums / discounts) ----
  const ctxHits = CONTEXT_RULES.filter((c) => c.re.test(t));
  if (ctxHits.length && !/^(why|what|how|which)\b/.test(t)) {
    intent = "context";
    session = snapshot(session);
    const notes: string[] = [];
    for (const c of ctxHits) {
      const m = t.match(c.re)?.[0] ?? "";
      const keyword = c.keyword(m);
      const amount = ctxHits.length === 1 && p ? (c.pct < 0 ? -p : p) : c.pct;
      const l = upsertLearning(
        store,
        (x) => x.kind === "premium_rule" && x.keyword === keyword,
        () => ({ id: uid("LRN"), kind: "premium_rule", scope: "All Bengaluru", keyword, pct: amount, text: `${c.label}: ${pct(amount)}`, evidence: [`${subject.title}: “${message}”`], timesApplied: 0, active: true, createdAt: nowIso(), updatedAt: nowIso() }),
        (x) => {
          x.pct = amount;
          x.text = `${c.label}: ${pct(amount)}`;
          x.evidence = [...x.evidence, `${subject.title}: “${message}”`].slice(-10);
        },
      );
      if (!session.context.some((x) => x.id === l.id)) session.context.push({ id: l.id, label: l.text, pct: amount, source: `you said “${message}”` });
      learned.push({ ...ref(l), text: `${l.text} (auto-applies when a property's notes mention “${keyword}”)` });
      notes.push(`${c.label} (${pct(amount)})`);
    }
    reply = `Added ${notes.join(" and ")} to this property. I've stored ${notes.length > 1 ? "these as premium rules" : "it as a premium rule"} so future listings whose notes mention it get the adjustment automatically.`;
    if (!p && ctxHits.length === 1) reply += " If you think the effect is different, tell me (e.g. “renovated is worth 6%”).";
    chips = ["Undo", "Why this price?", "Approve"];
    return finish();
  }

  // ---- questions ----
  intent = "question";
  const rec = before;
  const inc = rec.comps.filter((c) => c.included);

  if (refs.length) {
    reply = refs
      .slice(0, 2)
      .map((c) => {
        const adj = [...c.adjustments].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 4);
        return (
          `**C${c.index} · ${c.lease.title}** — ${c.lease.bhk} BHK, ${c.lease.sqft} sq ft, ${c.lease.furnishing.toLowerCase()}, ${c.lease.location.streetType.toLowerCase()}, ${c.lease.location.floodRisk.toLowerCase()} flood risk. ` +
          `Leased ${inr(c.lease.rent)} on ${c.lease.leaseDate} (${c.distanceKm.toFixed(1)} km away). ` +
          `Similarity ${Math.round(c.similarity * 100)}%${c.matchReasons.length ? ` (${c.matchReasons.join(", ").toLowerCase()})` : ""}. ` +
          `Biggest adjustments: ${adj.map((a) => `${a.label} ${pct(a.pct)}`).join(", ")} → ${inr(round500(c.adjustedRent))} for this home. ` +
          (c.included ? `It carries ${(c.effectiveWeight * 100).toFixed(0)}% of the final price.` : `Currently excluded: ${c.excludedReason}.`)
        );
      })
      .join("\n\n");
    chips = refs[0].included ? [`Remove C${refs[0].index}`, `Trust C${refs[0].index} more`] : [`Add back C${refs[0].index}`];
    return finish();
  }

  if (/learn|remember|memory|what (have|did) you (learn|store)|applied/.test(t)) {
    const active = store.learnings.filter((l) => l.active);
    reply = active.length
      ? `I have ${active.length} active learning${active.length > 1 ? "s" : ""}:\n` + active.slice(-8).map((l) => `• ${l.text} (${l.scope})`).join("\n") + (rec.appliedLearnings.length ? `\n\n${rec.appliedLearnings.length} of them shape this property's price.` : "")
      : "Nothing stored yet. Tell me what the comps miss (e.g. “school quality matters a lot here”) or approve a price and I'll start learning.";
    chips = ["Why this price?"];
    return finish();
  }

  if (/confiden|range|how sure|certain|accura|reliab/.test(t)) {
    const avgSim = inc.reduce((a, c) => a + c.similarity, 0) / Math.max(inc.length, 1);
    reply = `Confidence is **${rec.confidenceLabel} (${rec.confidence}/100)**, range ${inr(rec.low)}–${inr(rec.high)}. It's based on ${inc.length} included comps with an average ${Math.round(avgSim * 100)}% similarity and how tightly their adjusted rents agree. Removing outliers or adding close matches tightens it.`;
    chips = ["Add more comps", "Remove the least similar comp"];
    return finish();
  }

  const qFactor = factorHits[0];
  if (qFactor && !/(why|how).*(price|rent|recommend)\b(?!.*(school|flood|nois|park|shop|metro))/.test(t)) {
    const c = rec.contributions.find((x) => x.factor === qFactor);
    const L = subject.location;
    const facts: Partial<Record<FactorKey, string>> = {
      school: `best school within 2 km is rated ${L.schoolRating}/10, ${L.nearestSchoolKm} km away`,
      noise: `modelled road noise is ${L.roadNoiseDb} dB (quiet residential ≈ 50 dB, busy main road ≈ 72 dB); street type: ${L.streetType.toLowerCase()}`,
      flood: `the address sits in a ${L.floodRisk.toLowerCase()} flood-risk band`,
      shops: `${L.shopsWithin1km} shops and services within 1 km`,
      parks: `${L.parksWithin1km} parks within 1 km, nearest ${L.nearestParkM} m away`,
      street: `it's on a ${L.streetType.toLowerCase()}, ${L.distToMainRoadM} m from the nearest main road`,
      metro: `nearest metro station is ${L.metroDistKm} km away`,
      commute: `nearest major tech hub is ${L.techParkDistKm} km away`,
      age: `building is ${subject.ageYears} years old`,
      furnishing: `it's ${subject.furnishing.toLowerCase()}`,
      floor: `floor ${subject.floor} of ${subject.totalFloors}`,
      amenities: `${subject.type.toLowerCase()} with ${subject.amenities.join(", ").toLowerCase() || "no amenities"}`,
      parking: `${subject.parking} parking slot${subject.parking === 1 ? "" : "s"}`,
      appeal: `neighbourhood appeal score ${L.appealScore}/100 (blend of schools, parks, shops, noise, flood and transit)`,
    };
    const fm = rec.factorMultipliers[qFactor];
    reply = `**${FACTOR_LABELS[qFactor]}**: ${facts[qFactor] ?? ""}. `;
    reply += c ? `Compared with a typical ${subject.locality} home that's worth ${signedInr(c.amount)}/month here.` : `It's roughly in line with a typical ${subject.locality} home, so it barely moves the price.`;
    if (fm && fm !== 1) reply += ` A stored learning has set its weight to ×${fm.toFixed(2)} for this area.`;
    if (c?.missedByRules) reply += ` Today's rule-based method ignores this factor.`;
    chips = [`${FACTOR_LABELS[qFactor]} matters more here`, `${FACTOR_LABELS[qFactor]} matters less here`, "Why this price?"];
    return finish();
  }

  if (/(rule|current|existing|old|asking).*(price|method|quote|rent)|differ|vs (the )?rule|compared? (to|with) (the )?rule/.test(t)) {
    const gap = rec.finalRent - rec.ruleBasedRent;
    const missed = rec.contributions.filter((c) => c.missedByRules).slice(0, 4);
    reply = `The rule-based method quotes **${inr(rec.ruleBasedRent)}** (locality rate card × size, with fixed furnishing/type bumps). I recommend **${inr(rec.finalRent)}** (${signedInr(gap)}). The gap comes from local factors the rules can't see: ${missed.map((m) => `${m.label} ${signedInr(m.amount)}`).join(", ") || "none significant"}.`;
    chips = ["Why this price?", "How confident are you?"];
    return finish();
  }

  if (/neighbou?rhood|area like|locality|location|surroundings/.test(t)) {
    const L = subject.location;
    reply = `${subject.locality} micro-location for this home: appeal ${L.appealScore}/100 · schools ${L.schoolRating}/10 · ${L.roadNoiseDb} dB on a ${L.streetType.toLowerCase()} · ${L.shopsWithin1km} shops and ${L.parksWithin1km} parks within 1 km · ${L.floodRisk.toLowerCase()} flood risk · metro ${L.metroDistKm} km · tech hub ${L.techParkDistKm} km.`;
    chips = ["How much is flood risk costing?", "Why this price?"];
    return finish();
  }

  if (/how many comps|number of comps|which comps|list (the )?comps|show (the )?comps/.test(t)) {
    reply = `Using ${inc.length} comps (of ${rec.candidatesAvailable} candidates within 5 km / 18 months):\n` + inc.map((c) => "• " + compLine(c)).join("\n");
    chips = ["Add more comps", "Remove the least similar comp"];
    return finish();
  }

  if (isQuestion || /explain|break ?down|why|how/.test(t)) {
    const best = inc[0];
    reply =
      `I recommend **${inr(rec.finalRent)}/month** (range ${inr(rec.low)}–${inr(rec.high)}, ${rec.confidenceLabel.toLowerCase()} confidence).\n\n` +
      `**How:** I took ${inc.length} recent leases within ~5 km, ranked by similarity on size, bedrooms, type, furnishing, age *and* micro-location (schools, noise, street type, flood risk, parks, shops, metro). Each comp's rent was adjusted to this home and to today's market (+0.6%/month), then blended by similarity.` +
      (best ? ` Strongest comp: ${compLine(best)}.` : "") +
      `\n\n**Biggest drivers vs a typical ${subject.locality} home:** ${topDrivers(rec, 4) || "none significant"}.` +
      (rec.contextPct ? `\n\n**Property context:** ${pct(rec.contextPct)}.` : "") +
      (rec.calibrationPct ? `\n\n**Learned calibration** for ${subject.locality}: ${pct(rec.calibrationPct)}.` : "") +
      `\n\nThe rule-based quote is ${inr(rec.ruleBasedRent)} (${signedInr(rec.ruleBasedRent - rec.finalRent)} vs mine).`;
    chips = ["Compare with the rule-based price", "How confident are you?", best ? `Tell me about C${best.index}` : "Add more comps"];
    return finish();
  }

  intent = "unknown";
  reply = "I didn't quite catch that. I can explain the price, remove or re-weight comps, adjust the price, or learn from feedback like “parks matter a lot here”. Type “help” for examples.";
  return finish();
}

function ruleLearning(store: Store, rule: CompRule, scope: string, message: string): Learning {
  return upsertLearning(
    store,
    (l) => l.kind === "comp_rule" && l.rule?.type === rule.type && String(l.rule?.value ?? "") === String(rule.value ?? "") && l.scope === scope,
    () => ({ id: uid("LRN"), kind: "comp_rule", scope, rule, text: ruleText(rule), evidence: [message], timesApplied: 0, active: true, createdAt: nowIso(), updatedAt: nowIso() }),
    (l) => {
      l.evidence = [...l.evidence, message].slice(-10);
    },
  );
}

export { FLOOD_LEVEL };

// ---------------- structured actions from the UI (buttons, sliders, pickers) ----------------
// Same audit trail as chat: every action is logged as feedback and explained back to the user.
export function applyAction(subject: Subject, session0: SessionState, store: Store, action: ReviewAction): CopilotResult {
  const before = recommend(subject, session0, store);
  let session = session0;
  const learned: LearnedRef[] = [];
  let reply = "";
  let chips: string[] = [];
  let label = "";
  const comp = "leaseId" in action ? before.comps.find((c) => c.lease.id === action.leaseId) : undefined;
  const name = comp ? `C${comp.index} (${comp.lease.title})` : "";
  const fail = (msg: string): CopilotResult => ({ reply: msg, chips: DEFAULT_CHIPS, learned: [], intent: "error", session: session0, recommendation: before });

  switch (action.type) {
    case "remove": {
      if (!comp) return fail("That comp isn't in the current set.");
      session = snapshot(session);
      const why = (action.reason ?? "").trim().slice(0, 140);
      session.excluded[comp.lease.id] = why ? `Removed by you: “${why}”` : "Removed by you";
      session.extraComps = session.extraComps.filter((x) => x !== comp.lease.id);
      session.forceIncluded = session.forceIncluded.filter((x) => x !== comp.lease.id);
      label = `Removed ${name}${why ? ` — ${why}` : ""}`;
      reply = `Removed ${name}.`;
      if (why) {
        // a reason can carry a reusable rule ("it's on a main road", "older than 12 months", "different flood zone")
        const filters = parseFilters(why.toLowerCase(), subject, before).filter((f) => f.rule && f.test(comp));
        if (filters[0]?.rule) {
          const scope = GLOBAL_SCOPE.test(why.toLowerCase()) ? "All Bengaluru" : subject.locality;
          const l = ruleLearning(store, filters[0].rule, scope, `${subject.title}: removed ${name} — “${why}”`);
          learned.push(ref(l));
          reply += ` Your reason matches a reusable rule, so I saved “${l.text}” for ${scope === "All Bengaluru" ? "all of Bengaluru" : scope}.`;
        } else {
          reply += " Your reason is logged with the feedback.";
        }
      }
      chips = ["Undo", "Add more comps", "Why this price?"];
      break;
    }
    case "restore": {
      if (!comp) return fail("That comp isn't in the current set.");
      session = snapshot(session);
      delete session.excluded[comp.lease.id];
      if (comp.autoExcludedBy && !session.forceIncluded.includes(comp.lease.id)) session.forceIncluded.push(comp.lease.id);
      label = `Added back ${name}`;
      reply = `Added back ${name}.` + (comp.autoExcludedBy ? " It was excluded by a stored learning; I've overridden that for this property only." : "");
      chips = ["Undo", "Why this price?"];
      break;
    }
    case "add": {
      const cand = before.pool.find((p) => p.leaseId === action.leaseId);
      if (!cand) return fail("That lease isn't in the candidate pool.");
      session = snapshot(session);
      if (!session.extraComps.includes(cand.leaseId)) session.extraComps.push(cand.leaseId);
      if (cand.excludedBy && !session.forceIncluded.includes(cand.leaseId)) session.forceIncluded.push(cand.leaseId);
      delete session.excluded[cand.leaseId];
      label = `Added comp ${cand.title}`;
      reply =
        `Added ${cand.title} (${cand.bhk} BHK, ${inr(cand.rent)}, ${Math.round(cand.similarity * 100)}% match) as a comp.` +
        (cand.excludedBy ? ` It overrides the learning “${cand.excludedBy}” for this property only.` : "");
      chips = ["Undo", "Why this price?"];
      break;
    }
    case "weight": {
      if (!comp) return fail("That comp isn't in the current set.");
      const v = Math.max(0.25, Math.min(4, Number(action.value) || 1));
      session = snapshot(session);
      if (v === 1) delete session.weights[comp.lease.id];
      else session.weights[comp.lease.id] = v;
      label = `Weight of ${name} → ×${v}`;
      reply = `Set the weight of ${name} to ×${v}${v > 1 ? " — it now counts more than its similarity alone suggests" : v < 1 ? " — it now counts less" : " (normal)"}.`;
      chips = ["Undo", "Why this price?"];
      break;
    }
    case "correct": {
      if (!comp) return fail("That comp isn't in the current set.");
      const p = Math.max(-0.3, Math.min(0.3, Number(action.pct) || 0));
      session = snapshot(session);
      if (p === 0) delete session.rentOverrides[comp.lease.id];
      else session.rentOverrides[comp.lease.id] = p;
      label = `Corrected ${name} ${pct(p)}`;
      reply =
        p === 0
          ? `Cleared your correction on ${name}.`
          : `Corrected ${name}'s adjusted rent by ${pct(p)} — you're saying its achieved rent was ${p < 0 ? "above" : "below"} market.`;
      chips = ["Undo", "Why this price?"];
      break;
    }
    case "rate": {
      if (action.verdict === "right") {
        label = "Rated the price: about right";
        reply = `Thanks — logged that ${inr(before.finalRent)} looks right. Approve it when you're ready; approvals that agree with the model keep the ${subject.locality} calibration steady.`;
        chips = ["Approve", "How confident are you?"];
        break;
      }
      const dir = action.verdict === "high" ? -1 : 1;
      const amt = Math.max(0.005, Math.min(0.25, action.pct ?? 0.03));
      const target = round500(before.finalRent * (1 + dir * amt));
      const reason = (action.reason ?? "").trim().slice(0, 300);
      const t = reason.toLowerCase();
      session = snapshot(session);
      const explained: string[] = [];
      // 1) context the comps can't see → premium rule sized by the user's own correction
      const ctx = reason ? CONTEXT_RULES.find((c) => c.re.test(t)) : undefined;
      if (ctx) {
        const keyword = ctx.keyword(t.match(ctx.re)?.[0] ?? "");
        const signed = dir * amt;
        const l = upsertLearning(
          store,
          (x) => x.kind === "premium_rule" && x.keyword === keyword,
          () => ({ id: uid("LRN"), kind: "premium_rule", scope: "All Bengaluru", keyword, pct: signed, text: `${ctx.label}: ${pct(signed)}`, evidence: [`${subject.title}: “${reason}”`], timesApplied: 0, active: true, createdAt: nowIso(), updatedAt: nowIso() }),
          (x) => {
            x.pct = signed;
            x.text = `${ctx.label}: ${pct(signed)}`;
            x.evidence = [...x.evidence, `${subject.title}: “${reason}”`].slice(-10);
          },
        );
        if (!session.context.some((c) => c.id === l.id)) session.context.push({ id: l.id, label: l.text, pct: signed, source: `you said “${reason}”` });
        learned.push(ref(l));
        explained.push(`saved “${l.text}” as a premium rule for future listings that mention “${keyword}”`);
      } else if (reason) {
        // 2) a factor the model under- or over-weights
        const f = FACTOR_PATTERNS.find(([, re]) => re.test(t))?.[0];
        if (f) {
          const c = before.contributions.find((x) => x.factor === f);
          // too high + factor pushing the price up → it matters less; too high + factor pulling it down → its penalty should be stronger
          const up = c ? (dir < 0 ? c.amount < 0 : c.amount > 0) : dir > 0;
          const scope = GLOBAL_SCOPE.test(t) ? "All Bengaluru" : subject.locality;
          const l = factorLearning(store, f, up ? 1.3 : 0.7, scope, `${subject.title}: “${reason}”`);
          learned.push(ref(l));
          explained.push(`learned that ${FACTOR_LABELS[f].toLowerCase()} matters ${up ? "more" : "less"} in ${scope === "All Bengaluru" ? "Bengaluru" : scope}`);
        }
      }
      // bridge whatever the learning didn't explain with a manual adjustment, so the price lands where the user asked
      const mid = recommend(subject, session, store);
      const gap = target - mid.finalRent;
      if (gap !== 0) session.userAdjustAbs += gap;
      label = `Rated the price: too ${action.verdict} by ${(amt * 100).toFixed(0)}%${reason ? ` — ${reason}` : ""}`;
      reply = `Moved the price to **${inr(target)}** (${pct(dir * amt)}).`;
      if (explained.length) {
        const byLearning = mid.finalRent - before.finalRent;
        reply +=
          byLearning === 0
            ? ` From your reason I ${explained.join(" and ")}; that was already reflected in the price, so the ${signedInr(gap)} is a manual adjustment on this property.`
            : ` From your reason I ${explained.join(" and ")}. That explains ${signedInr(byLearning)} of the change${gap ? `; the remaining ${signedInr(gap)} is a manual adjustment on this property` : ""}.`;
      } else if (reason) {
        reply += " I couldn't map your reason to a factor or feature, so it's kept as a manual adjustment with your note.";
      } else {
        reply += " Add a reason next time (e.g. “noisy road” or “just renovated”) and I'll turn it into a reusable learning.";
      }
      chips = ["Why this price?", "Approve", "Undo"];
      break;
    }
    case "learning_scope": {
      const l = store.learnings.find((x) => x.id === action.id);
      if (!l) return fail("That learning no longer exists.");
      const scope = action.scope === "All Bengaluru" ? "All Bengaluru" : subject.locality;
      l.scope = scope;
      l.active = true;
      l.updatedAt = nowIso();
      if (l.kind === "factor_weight" && l.factor && l.multiplier) l.text = factorText(l.factor, l.multiplier, scope);
      label = `Learning scope → ${scope}`;
      reply = `Okay — “${l.text}” now applies to ${scope === "All Bengaluru" ? "all of Bengaluru" : scope + " only"}.`;
      learned.push(ref(l));
      break;
    }
    case "learning_off": {
      const l = store.learnings.find((x) => x.id === action.id);
      if (!l) return fail("That learning no longer exists.");
      l.active = false;
      l.updatedAt = nowIso();
      label = "Learning switched off";
      reply = `Switched off “${l.text}”. It won't be applied anywhere until you turn it back on from the Learnings page.`;
      break;
    }
  }

  const after = recommend(subject, session, store);
  const effect = after.finalRent !== before.finalRent ? `${inr(before.finalRent)} → ${inr(after.finalRent)}` : learned.length ? "Learning updated" : "No price change";
  logFeedback(store, subject, label, `ui_${action.type}`, effect, before.finalRent, after.finalRent);
  if (after.finalRent !== before.finalRent && action.type !== "rate") reply += `\n\nRecommended rent: ${inr(before.finalRent)} → **${inr(after.finalRent)}**.`;
  return { reply, chips: chips.length ? chips : DEFAULT_CHIPS, learned, intent: `ui_${action.type}`, session, recommendation: after };
}
