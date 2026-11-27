// Shared domain types for RentSense.

export type Furnishing = "Unfurnished" | "Semi-furnished" | "Fully furnished";
export type StreetType = "Main road" | "Arterial road" | "Residential street" | "Quiet lane";
export type FloodRisk = "Low" | "Medium" | "High";
export type PropertyType = "Apartment" | "Gated community" | "Independent floor" | "Villa";

export interface LocationFeatures {
  schoolRating: number; // 0-10, rating of best school within 2 km (UDISE+/board results proxy)
  nearestSchoolKm: number;
  roadNoiseDb: number; // modelled daytime road noise at the façade
  streetType: StreetType;
  distToMainRoadM: number;
  shopsWithin1km: number; // retail / grocery POIs (OSM / Google Places)
  parksWithin1km: number;
  nearestParkM: number;
  floodRisk: FloodRisk; // KSNDMC / BBMP flood-vulnerable locations
  metroDistKm: number;
  techParkDistKm: number; // distance to nearest major employment hub
  appealScore: number; // 0-100 composite neighbourhood appeal
}

export interface Property {
  id: string;
  title: string;
  address: string;
  locality: string;
  lat: number;
  lng: number;
  type: PropertyType;
  bhk: number;
  bathrooms: number;
  sqft: number;
  floor: number;
  totalFloors: number;
  ageYears: number;
  furnishing: Furnishing;
  parking: number;
  amenities: string[];
  location: LocationFeatures;
}

export interface Lease extends Property {
  rent: number; // monthly rent achieved, INR
  leaseDate: string; // ISO date
  daysOnMarket: number;
}

export interface Subject extends Property {
  ruleBasedRent: number; // what today's fixed-rule method would quote
  notes: string;
  status: "Needs pricing" | "In review" | "Priced";
}

export type FactorKey =
  | "school"
  | "noise"
  | "flood"
  | "shops"
  | "parks"
  | "street"
  | "metro"
  | "commute"
  | "age"
  | "furnishing"
  | "floor"
  | "amenities"
  | "parking"
  | "appeal"
  | "size"
  | "bhk"
  | "distance"
  | "recency";

export interface AdjustmentLine {
  factor: FactorKey;
  label: string;
  pct: number; // multiplicative adjustment applied to comp rent, e.g. 0.03 = +3%
  detail: string;
}

export interface CompResult {
  lease: Lease;
  index: number; // 1-based display number (C1, C2 ...)
  similarity: number; // 0-1
  distanceKm: number;
  monthsAgo: number;
  adjustments: AdjustmentLine[];
  adjustedRent: number;
  included: boolean;
  excludedReason?: string;
  autoExcludedBy?: string; // learning id that excluded it
  weightMultiplier: number; // user weight (1 = normal)
  rentOverridePct: number; // user said "C2 is overpriced by 10%" -> -0.1
  matchReasons: string[];
  mismatchReasons: string[];
  effectiveWeight: number; // share of final price, 0-1
}

export interface PoolItem {
  leaseId: string;
  title: string;
  address: string;
  locality: string;
  bhk: number;
  sqft: number;
  furnishing: Furnishing;
  rent: number;
  leaseDate: string;
  distanceKm: number;
  similarity: number;
  excludedBy?: string; // text of the learning that would exclude it
}

export interface LearnedRef {
  id: string;
  text: string;
  scope: string;
  kind: LearningKind;
}

export type ReviewAction =
  | { type: "remove"; leaseId: string; reason?: string }
  | { type: "restore"; leaseId: string }
  | { type: "add"; leaseId: string }
  | { type: "weight"; leaseId: string; value: number }
  | { type: "correct"; leaseId: string; pct: number }
  | { type: "rate"; verdict: "low" | "right" | "high"; pct?: number; reason?: string }
  | { type: "learning_scope"; id: string; scope: string }
  | { type: "learning_off"; id: string };

export interface FactorContribution {
  factor: FactorKey;
  label: string;
  amount: number; // INR effect vs locality-typical home
  detail: string;
  missedByRules: boolean;
}

export interface ContextAdjustment {
  id: string;
  label: string;
  pct: number;
  source: string;
}

export interface Recommendation {
  subjectId: string;
  modelRent: number; // comps-based, before user price adjustments
  calibrationPct: number; // learned locality calibration applied
  contextPct: number; // property-specific context premiums
  context: ContextAdjustment[]; // itemised: from feedback in this review + auto-applied premium learnings
  userAdjustPct: number;
  userAdjustAbs: number;
  userSetPrice: number | null;
  finalRent: number;
  low: number;
  high: number;
  confidence: number; // 0-100
  confidenceLabel: "High" | "Medium" | "Low";
  ruleBasedRent: number;
  comps: CompResult[];
  candidatesAvailable: number;
  pool: PoolItem[]; // next-best candidates not currently shown, for "add a comp"

  contributions: FactorContribution[];
  appliedLearnings: { id: string; text: string }[];
  factorMultipliers: Partial<Record<FactorKey, number>>;
}

// ---- Session (per-property review) state, owned by the client and sent with every request ----

export interface SessionState {
  subjectId: string;
  excluded: Record<string, string>; // leaseId -> reason
  forceIncluded: string[]; // leaseIds the user put back even if a learning excluded them
  extraComps: string[]; // leaseIds the user pulled in from the candidate pool
  weights: Record<string, number>; // leaseId -> multiplier
  rentOverrides: Record<string, number>; // leaseId -> pct

  context: ContextAdjustment[];
  userAdjustPct: number;
  userAdjustAbs: number;
  userSetPrice: number | null;
  history: string[]; // serialized previous states for undo (JSON strings)
  approved?: { rent: number; at: string; note: string };
}

// ---- Learnings (persisted, in-memory on the server, mirrored in the browser) ----

export type LearningKind = "factor_weight" | "comp_rule" | "premium_rule" | "calibration";

export interface CompRule {
  type: "exclude_street" | "exclude_flood_mismatch" | "max_age_months" | "max_distance_km" | "exclude_furnishing" | "exclude_bhk_mismatch";
  value?: string | number;
}

export interface Learning {
  id: string;
  kind: LearningKind;
  scope: string; // "All Bengaluru" or a locality name
  text: string; // human-readable statement of the learning
  factor?: FactorKey;
  multiplier?: number;
  rule?: CompRule;
  keyword?: string;
  pct?: number;
  evidence: string[]; // user messages / events that produced it
  timesApplied: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackEvent {
  id: string;
  at: string;
  subjectId: string;
  subjectTitle: string;
  locality: string;
  message: string;
  intent: string;
  effect: string;
  priceBefore: number;
  priceAfter: number;
}

export interface Store {
  learnings: Learning[];
  feedback: FeedbackEvent[];
  approvals: { subjectId: string; locality: string; modelRent: number; finalRent: number; at: string }[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  at: string;
  chips?: string[];
  learned?: LearnedRef[];
  intent?: string; // copilot intent that produced this reply (drives the guided demo)
  kind?: "action"; // user message generated by a button / control rather than typed
  price?: number; // recommendation after this reply (review timeline)
  priceChange?: { from: number; to: number };
}
