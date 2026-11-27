// RentSense pricing engine.
// 1) Retrieve candidate comparables (geo + recency + bedroom filter)
// 2) Score similarity on structural AND micro-location features (school, noise, flood, parks, shops, street ...)
// 3) Adjust each comp's achieved rent to the subject with hedonic adjustments (+ market trend)
// 4) Blend adjusted rents by similarity weight, apply learned calibration and context premiums
// Learnings change factor importance, auto-exclude comps, add premiums and calibrate localities.

import { LEASES, LOCALITIES, TODAY_ISO, localityByName, monthsBetween } from "./data";
import type {
  AdjustmentLine,
  CompResult,
  CompRule,
  ContextAdjustment,
  FactorContribution,
  FactorKey,
  FloodRisk,
  Furnishing,
  Lease,
  Learning,
  Property,
  PropertyType,
  Recommendation,
  SessionState,
  Store,
  StreetType,
  Subject,
} from "./types";

export const FACTOR_LABELS: Record<FactorKey, string> = {
  school: "School quality",
  noise: "Road noise",
  flood: "Flood risk",
  shops: "Nearby shops",
  parks: "Parks & green space",
  street: "Street type",
  metro: "Metro access",
  commute: "Commute to tech hubs",
  age: "Building age",
  furnishing: "Furnishing",
  floor: "Floor level",
  amenities: "Community & amenities",
  parking: "Parking",
  appeal: "Neighbourhood appeal",
  size: "Size (sq ft)",
  bhk: "Bedrooms",
  distance: "Locality rate",
  recency: "Market movement",
};

const LOCATION_FACTORS: FactorKey[] = ["school", "noise", "flood", "shops", "parks", "street", "metro", "commute", "appeal"];

// ---------- feature value functions (engine's estimated coefficients) ----------
const FURN: Record<Furnishing, number> = { Unfurnished: 0, "Semi-furnished": 0.06, "Fully furnished": 0.14 };
const FURN_LEVEL: Record<Furnishing, number> = { Unfurnished: 0, "Semi-furnished": 1, "Fully furnished": 2 };
const TYPE: Record<PropertyType, number> = { Apartment: 0, "Gated community": 0.07, "Independent floor": 0.02, Villa: 0.12 };
const FLOOD: Record<FloodRisk, number> = { Low: 0, Medium: -0.04, High: -0.1 };
export const FLOOD_LEVEL: Record<FloodRisk, number> = { Low: 0, Medium: 1, High: 2 };
const STREET: Record<StreetType, number> = { "Main road": -0.03, "Arterial road": 0, "Residential street": 0, "Quiet lane": 0.02 };
const STREET_LEVEL: Record<StreetType, number> = { "Main road": 0, "Arterial road": 1, "Residential street": 2, "Quiet lane": 3 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ageF = (a: number) => Math.max(0.85, 1 - 0.006 * a);
const floorF = (f: number) => (f === 0 ? 0.97 : 1 + 0.004 * Math.min(f, 12));
const noiseF = (db: number) => -0.008 * Math.max(0, db - 55);
const parkF = (p: Property) => (p.location.nearestParkM < 300 ? 0.03 : 0) + 0.008 * Math.min(p.location.parksWithin1km, 4);
const metroF = (km: number) => -0.02 * clamp(km - 1, 0, 5);
const commuteF = (km: number) => -0.01 * clamp(km - 3, 0, 10);
const MARKET_GROWTH_PER_MONTH = 0.006;

export const round500 = (n: number) => Math.round(n / 500) * 500;
export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const pctStr = (p: number) => (p >= 0 ? "+" : "−") + Math.abs(p * 100).toFixed(1) + "%";

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// ---------- learnings → multipliers ----------
export function learningApplies(l: Learning, locality: string) {
  return l.active && (l.scope === "All Bengaluru" || l.scope === locality);
}

export function factorMultipliers(store: Store, locality: string) {
  const m: Partial<Record<FactorKey, number>> = {};
  const used: Learning[] = [];
  for (const l of store.learnings) {
    if (l.kind === "factor_weight" && l.factor && l.multiplier && learningApplies(l, locality)) {
      m[l.factor] = (m[l.factor] ?? 1) * l.multiplier;
      used.push(l);
    }
  }
  return { m, used };
}

const mult = (m: Partial<Record<FactorKey, number>>, f: FactorKey) => m[f] ?? 1;

// ---------- adjustments: what would this comp have rented for if it were the subject? ----------
export function adjustmentsFor(subject: Property, comp: Lease, m: Partial<Record<FactorKey, number>>): { lines: AdjustmentLine[]; factor: number } {
  const S = subject.location;
  const C = comp.location;
  const lines: AdjustmentLine[] = [];
  const add = (factor: FactorKey, raw: number, detail: string) => {
    const pct = raw * mult(m, factor);
    if (Math.abs(pct) >= 0.0005) lines.push({ factor, label: FACTOR_LABELS[factor], pct, detail });
  };

  add("size", Math.pow(subject.sqft / comp.sqft, 0.92) - 1, `${subject.sqft} vs ${comp.sqft} sq ft`);
  if (comp.locality !== subject.locality) {
    const ratio = localityByName(subject.locality).basePerSqft / localityByName(comp.locality).basePerSqft - 1;
    add("distance", ratio, `${comp.locality} → ${subject.locality} rate card`);
  }
  add("furnishing", (1 + FURN[subject.furnishing]) / (1 + FURN[comp.furnishing]) - 1, `${comp.furnishing} → ${subject.furnishing}`);
  add("amenities", (1 + TYPE[subject.type]) / (1 + TYPE[comp.type]) - 1 + 0.012 * (subject.amenities.length - comp.amenities.length), `${comp.type}, ${comp.amenities.length} amenities → ${subject.type}, ${subject.amenities.length}`);
  add("age", ageF(subject.ageYears) / ageF(comp.ageYears) - 1, `${comp.ageYears} yrs → ${subject.ageYears} yrs old`);
  add("floor", floorF(subject.floor) / floorF(comp.floor) - 1, `Floor ${comp.floor} → ${subject.floor}`);
  add("parking", 0.02 * (Math.min(subject.parking, 2) - Math.min(comp.parking, 2)), `${comp.parking} → ${subject.parking} slots`);
  add("school", 0.028 * (S.schoolRating - C.schoolRating), `School rating ${C.schoolRating} → ${S.schoolRating}`);
  add("noise", noiseF(S.roadNoiseDb) - noiseF(C.roadNoiseDb), `${C.roadNoiseDb} dB → ${S.roadNoiseDb} dB`);
  add("street", STREET[S.streetType] - STREET[C.streetType], `${C.streetType} → ${S.streetType}`);
  add("shops", 0.025 * Math.log(Math.max(S.shopsWithin1km, 10) / Math.max(C.shopsWithin1km, 10)), `${C.shopsWithin1km} → ${S.shopsWithin1km} shops within 1 km`);
  add("parks", parkF(subject) - parkF(comp), `Nearest park ${C.nearestParkM} m → ${S.nearestParkM} m`);
  add("flood", FLOOD[S.floodRisk] - FLOOD[C.floodRisk], `${C.floodRisk} → ${S.floodRisk} flood risk`);
  add("metro", metroF(S.metroDistKm) - metroF(C.metroDistKm), `Metro ${C.metroDistKm} km → ${S.metroDistKm} km`);
  add("commute", commuteF(S.techParkDistKm) - commuteF(C.techParkDistKm), `Tech hub ${C.techParkDistKm} km → ${S.techParkDistKm} km`);
  const months = monthsBetween(comp.leaseDate);
  lines.push({ factor: "recency", label: FACTOR_LABELS.recency, pct: Math.pow(1 + MARKET_GROWTH_PER_MONTH, months) - 1, detail: `Leased ${months.toFixed(1)} months ago; market +0.6%/month` });

  const factor = lines.reduce((acc, l) => acc * (1 + l.pct), 1);
  return { lines, factor };
}

// ---------- similarity ----------
export function similarity(subject: Property, comp: Lease, m: Partial<Record<FactorKey, number>>) {
  const S = subject.location;
  const C = comp.location;
  const km = haversineKm(subject, comp);
  const months = monthsBetween(comp.leaseDate);
  const terms: { f: FactorKey; w: number; x: number; good: string; bad: string }[] = [
    { f: "distance", w: 1.0, x: km / 1.5, good: `${km.toFixed(1)} km away`, bad: `${km.toFixed(1)} km away` },
    { f: "bhk", w: 1.2, x: Math.abs(subject.bhk - comp.bhk), good: `Same ${subject.bhk} BHK`, bad: `${comp.bhk} BHK vs ${subject.bhk} BHK` },
    { f: "size", w: 0.6, x: Math.abs(Math.log(subject.sqft / comp.sqft)) / 0.2, good: "Similar size", bad: `${comp.sqft} vs ${subject.sqft} sq ft` },
    { f: "amenities", w: 0.5, x: subject.type === comp.type ? 0 : 0.8, good: `Also ${comp.type.toLowerCase()}`, bad: `${comp.type} vs ${subject.type}` },
    { f: "furnishing", w: 0.3, x: Math.abs(FURN_LEVEL[subject.furnishing] - FURN_LEVEL[comp.furnishing]), good: "Same furnishing", bad: `${comp.furnishing}` },
    { f: "age", w: 0.3, x: Math.abs(subject.ageYears - comp.ageYears) / 10, good: "Similar building age", bad: `${comp.ageYears} yrs vs ${subject.ageYears} yrs old` },
    { f: "school", w: 0.5, x: Math.abs(S.schoolRating - C.schoolRating) / 1.5, good: "Similar school access", bad: `School rating ${C.schoolRating} vs ${S.schoolRating}` },
    { f: "noise", w: 0.5, x: Math.abs(S.roadNoiseDb - C.roadNoiseDb) / 10, good: "Similar noise level", bad: `${C.roadNoiseDb} dB vs ${S.roadNoiseDb} dB` },
    { f: "street", w: 0.4, x: Math.abs(STREET_LEVEL[S.streetType] - STREET_LEVEL[C.streetType]) / 2, good: `Same street type`, bad: `${C.streetType} vs ${S.streetType}` },
    { f: "flood", w: 0.6, x: Math.abs(FLOOD_LEVEL[S.floodRisk] - FLOOD_LEVEL[C.floodRisk]), good: "Same flood risk", bad: `${C.floodRisk} vs ${S.floodRisk} flood risk` },
    { f: "parks", w: 0.2, x: Math.abs(parkF(subject) - parkF(comp)) / 0.02, good: "Similar park access", bad: "Different park access" },
    { f: "shops", w: 0.2, x: Math.abs(Math.log(Math.max(S.shopsWithin1km, 10) / Math.max(C.shopsWithin1km, 10))) / 0.5, good: "Similar retail nearby", bad: `${C.shopsWithin1km} vs ${S.shopsWithin1km} shops nearby` },
    { f: "metro", w: 0.3, x: Math.abs(S.metroDistKm - C.metroDistKm) / 2, good: "Similar metro access", bad: `Metro ${C.metroDistKm} km vs ${S.metroDistKm} km` },
    { f: "recency", w: 0.4, x: months / 12, good: `Leased ${months < 1 ? "this month" : Math.round(months) + " mo ago"}`, bad: `Leased ${Math.round(months)} months ago` },
  ];
  let d = 0;
  const contrib: { t: (typeof terms)[number]; v: number }[] = [];
  for (const t of terms) {
    const v = t.w * mult(m, t.f) * t.x * t.x;
    d += v;
    contrib.push({ t, v });
  }
  const sim = Math.exp(-d / 6);
  const match = contrib.filter((c) => c.v < 0.03).sort((a, b) => b.t.w - a.t.w).slice(0, 3).map((c) => c.t.good);
  const mismatch = contrib.filter((c) => c.v >= 0.15).sort((a, b) => b.v - a.v).slice(0, 3).map((c) => c.t.bad);
  return { sim, km, months, match, mismatch };
}

// ---------- comp rules learned from feedback ----------
export function ruleText(rule: CompRule): string {
  switch (rule.type) {
    case "exclude_street":
      return `Don't use ${String(rule.value).toLowerCase()} comps for homes that aren't on one`;
    case "exclude_flood_mismatch":
      return "Only compare with homes in the same flood-risk band";
    case "max_age_months":
      return `Ignore leases older than ${rule.value} months`;
    case "max_distance_km":
      return `Ignore comps more than ${rule.value} km away`;
    case "exclude_furnishing":
      return `Don't use ${String(rule.value).toLowerCase()} comps unless the home is too`;
    case "exclude_bhk_mismatch":
      return "Only use comps with the same number of bedrooms";
  }
}

export function ruleExcludes(rule: CompRule, subject: Property, comp: Lease, km: number, months: number): boolean {
  switch (rule.type) {
    case "exclude_street":
      return comp.location.streetType === rule.value && subject.location.streetType !== rule.value;
    case "exclude_flood_mismatch":
      return comp.location.floodRisk !== subject.location.floodRisk;
    case "max_age_months":
      return months > Number(rule.value);
    case "max_distance_km":
      return km > Number(rule.value);
    case "exclude_furnishing":
      return comp.furnishing === rule.value && subject.furnishing !== rule.value;
    case "exclude_bhk_mismatch":
      return comp.bhk !== subject.bhk;
  }
}

// ---------- typical home in a locality (for "why" explanations) ----------
function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function typicalLease(subject: Property): Lease {
  const pool = LEASES.filter((l) => l.locality === subject.locality);
  const mode = <T,>(arr: T[]) => {
    const counts = new Map<T, number>();
    arr.forEach((a) => counts.set(a, (counts.get(a) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };
  const floodSorted = pool.map((p) => p.location.floodRisk).sort((a, b) => FLOOD_LEVEL[a] - FLOOD_LEVEL[b]);
  return {
    ...subject,
    id: "typical",
    rent: 0,
    leaseDate: TODAY_ISO,
    daysOnMarket: 0,
    location: {
      schoolRating: median(pool.map((p) => p.location.schoolRating)),
      nearestSchoolKm: median(pool.map((p) => p.location.nearestSchoolKm)),
      roadNoiseDb: median(pool.map((p) => p.location.roadNoiseDb)),
      streetType: "Residential street",
      distToMainRoadM: median(pool.map((p) => p.location.distToMainRoadM)),
      shopsWithin1km: median(pool.map((p) => p.location.shopsWithin1km)),
      parksWithin1km: median(pool.map((p) => p.location.parksWithin1km)),
      nearestParkM: median(pool.map((p) => p.location.nearestParkM)),
      floodRisk: floodSorted[Math.floor(floodSorted.length / 2)],
      metroDistKm: median(pool.map((p) => p.location.metroDistKm)),
      techParkDistKm: median(pool.map((p) => p.location.techParkDistKm)),
      appealScore: median(pool.map((p) => p.location.appealScore)),
    },
    ageYears: median(pool.map((p) => p.ageYears)),
    floor: subject.floor,
    parking: mode(pool.map((p) => p.parking)),
  };
}

// ---------- main entry ----------
export const DEFAULT_COMPS = 8;
const CANDIDATE_RADIUS_KM = 5;
const MAX_MONTHS = 18;

export function emptySession(subjectId: string): SessionState {
  return { subjectId, excluded: {}, forceIncluded: [], extraComps: [], weights: {}, rentOverrides: {}, context: [], userAdjustPct: 0, userAdjustAbs: 0, userSetPrice: null, history: [] };
}

export interface Candidate {
  lease: Lease;
  sim: number;
  km: number;
  months: number;
  match: string[];
  mismatch: string[];
  ruleBy?: Learning;
}

export function candidatesFor(subject: Property, store: Store, m: Partial<Record<FactorKey, number>>): Candidate[] {
  const rules = store.learnings.filter((l) => l.kind === "comp_rule" && l.rule && learningApplies(l, subject.locality));
  return LEASES.filter((l) => Math.abs(l.bhk - subject.bhk) <= 1)
    .map((lease) => {
      const s = similarity(subject, lease, m);
      const ruleBy = rules.find((r) => ruleExcludes(r.rule!, subject, lease, s.km, s.months));
      return { lease, sim: s.sim, km: s.km, months: s.months, match: s.match, mismatch: s.mismatch, ruleBy };
    })
    .filter((c) => c.km <= CANDIDATE_RADIUS_KM && c.months <= MAX_MONTHS)
    .sort((a, b) => b.sim - a.sim);
}

export function recommend(subject: Subject, session: SessionState, store: Store): Recommendation {
  const { m, used: factorLearnings } = factorMultipliers(store, subject.locality);
  const cands = candidatesFor(subject, store, m);

  // Default set: best DEFAULT_COMPS that no learning excludes; also surface rule-excluded ones that would have made the cut.
  const shown: Candidate[] = [];
  let kept = 0;
  for (const c of cands) {
    const ruleExcluded = c.ruleBy && !session.forceIncluded.includes(c.lease.id);
    if (kept >= DEFAULT_COMPS && !session.extraComps.includes(c.lease.id) && !session.forceIncluded.includes(c.lease.id)) continue;
    if (ruleExcluded) {
      if (shown.filter((s) => s.ruleBy).length < 6) shown.push(c);
      continue;
    }
    shown.push(c);
    kept++;
  }
  // user-added extras that might not be in the default window
  for (const id of session.extraComps) {
    if (!shown.find((s) => s.lease.id === id)) {
      const c = cands.find((x) => x.lease.id === id);
      if (c) shown.push(c);
    }
  }

  const ruleHits = new Map<string, Learning>();
  const comps: CompResult[] = shown.map((c, i) => {
    const { lines, factor } = adjustmentsFor(subject, c.lease, m);
    const override = session.rentOverrides[c.lease.id] ?? 0;
    const userExcluded = session.excluded[c.lease.id];
    const ruleExcluded = c.ruleBy && !session.forceIncluded.includes(c.lease.id) ? c.ruleBy : undefined;
    if (ruleExcluded) ruleHits.set(ruleExcluded.id, ruleExcluded);
    return {
      lease: c.lease,
      index: i + 1,
      similarity: c.sim,
      distanceKm: c.km,
      monthsAgo: c.months,
      adjustments: lines,
      adjustedRent: c.lease.rent * factor * (1 + override),
      included: !userExcluded && !ruleExcluded,
      excludedReason: userExcluded || (ruleExcluded ? `Learning: ${ruleExcluded.text}` : undefined),
      autoExcludedBy: ruleExcluded?.id,
      weightMultiplier: session.weights[c.lease.id] ?? 1,
      rentOverridePct: override,
      matchReasons: c.match,
      mismatchReasons: c.mismatch,
      effectiveWeight: 0,
    };
  });

  const inc = comps.filter((c) => c.included);
  const rawW = inc.map((c) => c.similarity * c.similarity * c.weightMultiplier);
  const sumW = rawW.reduce((a, b) => a + b, 0) || 1;
  inc.forEach((c, i) => (c.effectiveWeight = rawW[i] / sumW));
  const modelRent = inc.length ? inc.reduce((a, c) => a + c.adjustedRent * c.effectiveWeight, 0) : subject.ruleBasedRent;
  const mean = modelRent;
  const variance = inc.reduce((a, c) => a + c.effectiveWeight * (c.adjustedRent - mean) ** 2, 0);
  const cv = inc.length > 1 ? Math.sqrt(variance) / mean : 0.12;

  // learned locality calibration (from approved prices)
  // (not re-applied to a property that is already approved — its own approval is what produced the calibration)
  const calib = session.approved ? undefined : store.learnings.find((l) => l.kind === "calibration" && l.active && l.scope === subject.locality);
  const calibrationPct = calib?.pct ?? 0;

  // context premiums: explicit in this session + learned premium rules that match the property notes
  const appliedLearnings: { id: string; text: string }[] = [];
  const context: ContextAdjustment[] = [...session.context];
  const notes = subject.notes.toLowerCase();
  for (const l of store.learnings) {
    if (l.kind === "premium_rule" && l.keyword && l.pct !== undefined && learningApplies(l, subject.locality)) {
      const already = context.some((c) => c.label.toLowerCase() === l.text.toLowerCase() || c.id === l.id || c.source.includes(l.keyword!));
      if (!already && notes.includes(l.keyword.toLowerCase())) {
        context.push({ id: l.id, label: l.text, pct: l.pct, source: `learning (notes mention “${l.keyword}”)` });
        appliedLearnings.push({ id: l.id, text: `${l.text} — notes mention “${l.keyword}”` });
      }
    }
  }
  const contextPct = context.reduce((a, c) => a + c.pct, 0);

  factorLearnings.forEach((l) => appliedLearnings.push({ id: l.id, text: l.text }));
  ruleHits.forEach((l) => appliedLearnings.push({ id: l.id, text: l.text }));
  if (calib) appliedLearnings.push({ id: calib.id, text: calib.text });

  const beforeUser = modelRent * (1 + calibrationPct) * (1 + contextPct);
  const finalRent = session.userSetPrice ?? round500(beforeUser * (1 + session.userAdjustPct) + session.userAdjustAbs);
  const band = clamp(cv, 0.03, 0.12);
  const avgSim = inc.length ? inc.reduce((a, c) => a + c.similarity, 0) / inc.length : 0;
  let confidence = 100 - Math.max(0, 6 - inc.length) * 8 - (1 - avgSim) * 55 - cv * 180;
  confidence = Math.round(clamp(confidence, 15, 96));

  return {
    subjectId: subject.id,
    modelRent: round500(modelRent),
    calibrationPct,
    contextPct,
    context,
    userAdjustPct: session.userAdjustPct,
    userAdjustAbs: session.userAdjustAbs,
    userSetPrice: session.userSetPrice,
    finalRent,
    low: round500(finalRent * (1 - band)),
    high: round500(finalRent * (1 + band)),
    confidence,
    confidenceLabel: confidence >= 75 ? "High" : confidence >= 55 ? "Medium" : "Low",
    ruleBasedRent: subject.ruleBasedRent,
    comps,
    candidatesAvailable: cands.length,
    pool: cands
      .filter((c) => !shown.some((x) => x.lease.id === c.lease.id))
      .slice(0, 30)
      .map((c) => ({
        leaseId: c.lease.id,
        title: c.lease.title,
        address: c.lease.address,
        locality: c.lease.locality,
        bhk: c.lease.bhk,
        sqft: c.lease.sqft,
        furnishing: c.lease.furnishing,
        rent: c.lease.rent,
        leaseDate: c.lease.leaseDate,
        distanceKm: c.km,
        similarity: c.sim,
        excludedBy: c.ruleBy?.text,
      })),
    contributions: contributions(subject, beforeUser, m),
    appliedLearnings,
    factorMultipliers: m,
  };
}

/** How each factor moves this home's rent vs a typical home of the same size/type in the locality. */
export function contributions(subject: Subject, price: number, m: Partial<Record<FactorKey, number>>): FactorContribution[] {
  const typical = typicalLease(subject);
  const { lines } = adjustmentsFor(subject, typical, m);
  const relevant = lines.filter((l) => l.factor !== "recency" && l.factor !== "size");
  const total = relevant.reduce((a, l) => a * (1 + l.pct), 1);
  const base = price / total;
  return relevant
    .map((l) => ({
      factor: l.factor,
      label: l.label,
      amount: Math.round((base * l.pct) / 100) * 100,
      detail: "Typical home → this home: " + l.detail,
      missedByRules: LOCATION_FACTORS.includes(l.factor) || ["age", "floor", "parking"].includes(l.factor),
    }))
    .filter((c) => Math.abs(c.amount) >= 100)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

export { LOCALITIES, pctStr };
