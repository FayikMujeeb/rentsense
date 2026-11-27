// Synthetic but realistic Bengaluru dataset.
// Every number is generated deterministically from a fixed seed, so the demo is reproducible.
// In production these records come from the company's lease system + external location feeds
// (see /approach for the real sources each field maps to).

import type { Furnishing, FloodRisk, Lease, LocationFeatures, PropertyType, StreetType, Subject } from "./types";

// ---------- deterministic RNG ----------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261127);
const r = (min: number, max: number) => min + rand() * (max - min);
const ri = (min: number, max: number) => Math.floor(r(min, max + 1));
const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const gauss = () => {
  // Box-Muller
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const round = (n: number, step: number) => Math.round(n / step) * step;

// ---------- localities ----------
export interface Locality {
  name: string;
  lat: number;
  lng: number;
  basePerSqft: number; // typical achieved rent per sq ft per month (INR), unfurnished mid-age 2BHK
  school: number;
  shops: number;
  parks: number;
  flood: FloodRisk[]; // possible flood zones, weighted by repetition
  metroKm: number;
  techKm: number;
  streets: StreetType[];
  roads: string[]; // street names used for addresses
}

export const LOCALITIES: Locality[] = [
  { name: "Koramangala", lat: 12.9352, lng: 77.6245, basePerSqft: 42, school: 8.4, shops: 160, parks: 3, flood: ["Low", "Medium", "Medium", "High"], metroKm: 2.2, techKm: 4, streets: ["Main road", "Arterial road", "Residential street", "Residential street", "Quiet lane"], roads: ["80 Feet Road", "5th Block", "1st Block", "6th Block", "Sony World Junction"] },
  { name: "Indiranagar", lat: 12.9784, lng: 77.6408, basePerSqft: 47, school: 8.0, shops: 180, parks: 3, flood: ["Low", "Low", "Medium"], metroKm: 0.9, techKm: 5, streets: ["Main road", "Main road", "Residential street", "Residential street", "Quiet lane"], roads: ["100 Feet Road", "12th Main", "HAL 2nd Stage", "Defence Colony", "CMH Road"] },
  { name: "HSR Layout", lat: 12.9116, lng: 77.6474, basePerSqft: 38, school: 7.6, shops: 130, parks: 4, flood: ["Low", "Medium", "Medium"], metroKm: 1.6, techKm: 4, streets: ["Arterial road", "Residential street", "Residential street", "Quiet lane", "Quiet lane"], roads: ["Sector 1", "Sector 2", "Sector 6", "27th Main", "Agara Lake Road"] },
  { name: "Bellandur", lat: 12.926, lng: 77.6762, basePerSqft: 33, school: 7.0, shops: 90, parks: 2, flood: ["Medium", "High", "High"], metroKm: 4.0, techKm: 1.5, streets: ["Main road", "Arterial road", "Residential street", "Quiet lane"], roads: ["Outer Ring Road", "Green Glen Layout", "Kadubeesanahalli", "Bellandur Lake Road"] },
  { name: "Whitefield", lat: 12.9698, lng: 77.75, basePerSqft: 30, school: 8.1, shops: 110, parks: 2, flood: ["Low", "Low", "Medium"], metroKm: 1.2, techKm: 1.8, streets: ["Main road", "Arterial road", "Residential street", "Quiet lane"], roads: ["ITPL Main Road", "Hope Farm", "Varthur Road", "Kundalahalli", "EPIP Zone"] },
  { name: "Marathahalli", lat: 12.9569, lng: 77.7011, basePerSqft: 29, school: 6.6, shops: 140, parks: 1, flood: ["Low", "Medium", "Medium"], metroKm: 3.0, techKm: 2.5, streets: ["Main road", "Main road", "Arterial road", "Residential street"], roads: ["Outer Ring Road", "Munnekolala", "Kalamandir Road", "Old Airport Road"] },
  { name: "Electronic City", lat: 12.8452, lng: 77.6602, basePerSqft: 22, school: 6.5, shops: 70, parks: 2, flood: ["Low", "Low", "Medium"], metroKm: 1.6, techKm: 1.2, streets: ["Main road", "Arterial road", "Residential street", "Quiet lane"], roads: ["Phase 1", "Phase 2", "Neeladri Road", "Hosur Road"] },
  { name: "Jayanagar", lat: 12.925, lng: 77.5938, basePerSqft: 40, school: 8.6, shops: 170, parks: 5, flood: ["Low", "Low", "Low", "Medium"], metroKm: 1.0, techKm: 7, streets: ["Main road", "Residential street", "Residential street", "Quiet lane", "Quiet lane"], roads: ["4th Block", "9th Block", "11th Main", "South End Circle"] },
  { name: "JP Nagar", lat: 12.9063, lng: 77.5857, basePerSqft: 34, school: 7.6, shops: 120, parks: 4, flood: ["Low", "Low", "Medium"], metroKm: 1.3, techKm: 6, streets: ["Arterial road", "Residential street", "Residential street", "Quiet lane"], roads: ["2nd Phase", "6th Phase", "24th Main", "Outer Ring Road"] },
  { name: "Hebbal", lat: 13.0358, lng: 77.597, basePerSqft: 35, school: 7.1, shops: 80, parks: 3, flood: ["Low", "Medium", "Medium"], metroKm: 4.5, techKm: 3, streets: ["Main road", "Arterial road", "Residential street", "Quiet lane"], roads: ["Bellary Road", "Kempapura", "Hebbal Lake Road", "Sahakar Nagar"] },
  { name: "Sarjapur Road", lat: 12.91, lng: 77.686, basePerSqft: 28, school: 8.2, shops: 75, parks: 2, flood: ["Low", "Medium", "Medium"], metroKm: 6.0, techKm: 3.5, streets: ["Main road", "Arterial road", "Residential street", "Quiet lane", "Quiet lane"], roads: ["Kaikondrahalli", "Doddakannelli", "Carmelaram", "Wipro Corporate Road"] },
  { name: "Yelahanka", lat: 13.1007, lng: 77.5963, basePerSqft: 22, school: 6.6, shops: 60, parks: 3, flood: ["Low", "Low", "Medium"], metroKm: 6.5, techKm: 8, streets: ["Main road", "Residential street", "Residential street", "Quiet lane"], roads: ["New Town", "Puttenahalli", "Doddaballapur Road", "Attur Layout"] },
];

export const localityByName = (name: string) => LOCALITIES.find((l) => l.name === name)!;

// ---------- the "true" market model used only to synthesise past leases ----------
// The pricing engine does NOT read this function; it has to infer value from comparables.
const NOISE_BY_STREET: Record<StreetType, number> = { "Main road": 72, "Arterial road": 65, "Residential street": 56, "Quiet lane": 50 };
const FLOOD_PCT: Record<FloodRisk, number> = { Low: 0, Medium: -0.04, High: -0.1 };
const FURN_PCT: Record<Furnishing, number> = { Unfurnished: 0, "Semi-furnished": 0.06, "Fully furnished": 0.15 };
const TYPE_PCT: Record<PropertyType, number> = { Apartment: 0, "Gated community": 0.07, "Independent floor": 0.02, Villa: 0.12 };

export function marketRent(loc: Locality, p: Omit<Lease, "rent" | "leaseDate" | "daysOnMarket" | "id" | "title" | "address">, monthsAgo: number): number {
  const L = p.location;
  let m = 1;
  m *= 1 + FURN_PCT[p.furnishing];
  m *= 1 + TYPE_PCT[p.type];
  m *= Math.max(0.85, 1 - 0.006 * p.ageYears);
  m *= p.floor === 0 ? 0.97 : 1 + 0.004 * Math.min(p.floor, 12);
  m *= 1 + 0.02 * Math.min(p.parking, 2);
  m *= 1 + 0.012 * p.amenities.length;
  m *= 1 + 0.03 * (L.schoolRating - 7);
  m *= 1 - 0.008 * Math.max(0, L.roadNoiseDb - 55);
  m *= L.streetType === "Main road" ? 0.97 : L.streetType === "Quiet lane" ? 1.02 : 1;
  m *= 1 + 0.025 * Math.log(Math.max(L.shopsWithin1km, 10) / 100);
  m *= 1 + (L.nearestParkM < 300 ? 0.03 : 0) + 0.008 * Math.min(L.parksWithin1km, 4);
  m *= 1 + FLOOD_PCT[L.floodRisk];
  m *= 1 - 0.02 * Math.min(Math.max(L.metroDistKm - 1, 0), 5);
  m *= 1 - 0.01 * Math.min(Math.max(L.techParkDistKm - 3, 0), 10);
  const sizeFactor = Math.pow(p.sqft / 1100, 0.92) * 1100; // mild per-sqft discount for big homes
  const trend = Math.pow(1.006, -monthsAgo); // ~7% a year rental growth; older leases were cheaper
  return loc.basePerSqft * sizeFactor * m * trend;
}

export function appealFrom(L: Omit<LocationFeatures, "appealScore">): number {
  const s =
    40 +
    (L.schoolRating - 6) * 6 +
    Math.min(L.parksWithin1km, 5) * 3 +
    (L.nearestParkM < 400 ? 5 : 0) +
    Math.min(L.shopsWithin1km, 180) / 12 -
    Math.max(0, L.roadNoiseDb - 55) * 1.1 -
    (L.floodRisk === "High" ? 12 : L.floodRisk === "Medium" ? 5 : 0) -
    Math.max(0, L.metroDistKm - 1) * 1.5;
  return Math.round(Math.max(5, Math.min(98, s)));
}

function makeLocation(loc: Locality, streetType?: StreetType, flood?: FloodRisk): LocationFeatures {
  const st = streetType ?? pick(loc.streets);
  const dist = st === "Main road" ? ri(0, 30) : st === "Arterial road" ? ri(20, 120) : st === "Residential street" ? ri(120, 450) : ri(300, 800);
  const base: Omit<LocationFeatures, "appealScore"> = {
    schoolRating: Math.round(Math.min(9.8, Math.max(4.5, loc.school + gauss() * 0.6)) * 10) / 10,
    nearestSchoolKm: Math.round(r(0.3, 2.2) * 10) / 10,
    roadNoiseDb: Math.round(NOISE_BY_STREET[st] + gauss() * 2.5),
    streetType: st,
    distToMainRoadM: dist,
    shopsWithin1km: Math.max(12, Math.round(loc.shops * r(0.6, 1.3))),
    parksWithin1km: Math.max(0, Math.round(loc.parks + gauss() * 1.1)),
    nearestParkM: ri(120, 1400),
    floodRisk: flood ?? pick(loc.flood),
    metroDistKm: Math.round(Math.max(0.3, loc.metroKm + gauss() * 0.7) * 10) / 10,
    techParkDistKm: Math.round(Math.max(0.5, loc.techKm + gauss() * 1.2) * 10) / 10,
  };
  return { ...base, appealScore: appealFrom(base) };
}

const AMENITIES = ["Lift", "Power backup", "Gym", "Swimming pool", "Clubhouse", "Security", "Kids play area"];
const BUILDINGS = ["Residency", "Enclave", "Heights", "Apartments", "Towers", "Gardens", "Court", "Nest", "Meadows", "Arcade"];
const PREFIX = ["Sai", "Green", "Sri", "Lake", "Royal", "Silver", "Palm", "Maple", "Orchid", "Sunrise", "Amber", "Coral", "Cedar", "Lotus"];

function sqftFor(bhk: number) {
  return round(bhk === 1 ? r(520, 720) : bhk === 2 ? r(950, 1250) : bhk === 3 ? r(1350, 1800) : r(1950, 2600), 10);
}

const TODAY = new Date("2026-11-27T00:00:00Z");
export const TODAY_ISO = TODAY.toISOString().slice(0, 10);
export function monthsBetween(iso: string) {
  return (TODAY.getTime() - new Date(iso + "T00:00:00Z").getTime()) / (1000 * 60 * 60 * 24 * 30.44);
}

function genLease(loc: Locality, n: number): Lease {
  const bhk = pick([1, 2, 2, 2, 3, 3, 3, 4]);
  const type: PropertyType = bhk === 4 ? pick(["Gated community", "Villa", "Independent floor"]) : pick(["Apartment", "Apartment", "Gated community", "Independent floor"]);
  const totalFloors = type === "Independent floor" ? ri(2, 4) : type === "Villa" ? 3 : ri(4, 18);
  const floor = type === "Villa" ? 0 : ri(0, totalFloors);
  const amenityCount = type === "Gated community" || type === "Villa" ? ri(4, 7) : type === "Apartment" ? ri(1, 4) : ri(0, 2);
  const amenities = AMENITIES.slice(0, amenityCount);
  const location = makeLocation(loc);
  const angle = r(0, Math.PI * 2);
  const radiusKm = Math.sqrt(rand()) * 1.6;
  const lat = loc.lat + (radiusKm / 111) * Math.cos(angle);
  const lng = loc.lng + (radiusKm / (111 * Math.cos((loc.lat * Math.PI) / 180))) * Math.sin(angle);
  const monthsAgo = r(0.3, 18);
  const leaseDate = new Date(TODAY.getTime() - monthsAgo * 30.44 * 86400000).toISOString().slice(0, 10);
  const core = {
    locality: loc.name,
    lat,
    lng,
    type,
    bhk,
    bathrooms: Math.max(1, bhk - (rand() < 0.3 ? 1 : 0)),
    sqft: sqftFor(bhk),
    floor,
    totalFloors,
    ageYears: ri(1, 24),
    furnishing: pick<Furnishing>(["Unfurnished", "Semi-furnished", "Semi-furnished", "Fully furnished"]),
    parking: bhk >= 3 ? ri(1, 2) : ri(0, 1),
    amenities,
    location,
  };
  const rent = round(marketRent(loc, core, monthsAgo) * (1 + gauss() * 0.04), 500);
  const road = pick(loc.roads);
  const name = `${pick(PREFIX)} ${pick(BUILDINGS)}`;
  const unit = type === "Villa" ? `Villa ${ri(1, 60)}` : type === "Independent floor" ? `#${ri(1, 400)}, Floor ${floor}` : `Flat ${floor * 100 + ri(1, 8)}`;
  return {
    id: `L-${loc.name.slice(0, 3).toUpperCase()}-${String(n).padStart(3, "0")}`,
    title: type === "Independent floor" ? `${unit}, ${road}` : `${unit}, ${name}`,
    address: `${road}, ${loc.name}`,
    ...core,
    rent,
    leaseDate,
    daysOnMarket: Math.max(3, Math.round(18 + gauss() * 9)),
  };
}

export const LEASES: Lease[] = (() => {
  const out: Lease[] = [];
  let n = 1;
  for (const loc of LOCALITIES) {
    for (let i = 0; i < 22; i++) out.push(genLease(loc, n++));
  }
  return out;
})();

// ---------- properties waiting to be priced (hand-crafted scenarios) ----------
function subject(
  id: string,
  locName: string,
  dLat: number,
  dLng: number,
  s: Omit<Subject, "id" | "locality" | "lat" | "lng" | "location" | "ruleBasedRent" | "status"> & {
    loc: Partial<LocationFeatures> & { streetType: StreetType; floodRisk: FloodRisk };
  },
): Subject {
  const loc = localityByName(locName);
  const generated = makeLocation(loc, s.loc.streetType, s.loc.floodRisk);
  const merged = { ...generated, ...s.loc };
  const { appealScore: _ignored, ...rest } = merged;
  void _ignored;
  const location: LocationFeatures = { ...rest, appealScore: appealFrom(rest) };
  const { loc: _l, ...props } = s;
  void _l;
  return {
    id,
    locality: locName,
    lat: loc.lat + dLat,
    lng: loc.lng + dLng,
    location,
    status: "Needs pricing",
    ruleBasedRent: ruleBasedRent(loc, s.sqft, s.bhk, s.furnishing, s.type),
    ...props,
  };
}

/** Today's method: locality rate card × size, with a few fixed bumps. Blind to micro-location. */
export function ruleBasedRent(loc: Locality, sqft: number, bhk: number, furnishing: Furnishing, type: PropertyType): number {
  let v = loc.basePerSqft * 1.04 * sqft; // rate card is refreshed yearly, so it carries a flat uplift
  v *= furnishing === "Fully furnished" ? 1.12 : furnishing === "Semi-furnished" ? 1.05 : 1;
  v *= type === "Gated community" || type === "Villa" ? 1.08 : 1;
  v *= bhk >= 3 ? 0.98 : 1;
  return round(v, 500);
}

export const SUBJECTS: Subject[] = [
  subject("P-101", "Bellandur", 0.004, 0.006, {
    title: "Tower B-1204, Lakeview Residency",
    address: "Bellandur Lake Road, Bellandur",
    type: "Gated community", bhk: 3, bathrooms: 3, sqft: 1620, floor: 12, totalFloors: 16, ageYears: 6,
    furnishing: "Semi-furnished", parking: 1, amenities: ["Lift", "Power backup", "Gym", "Swimming pool", "Clubhouse", "Security"],
    notes: "Lake-facing tower. Basement parking flooded in Sept 2025 monsoon; owner fixed drainage.",
    loc: { streetType: "Residential street", floodRisk: "High", nearestParkM: 650, parksWithin1km: 1, schoolRating: 7.0, roadNoiseDb: 55, metroDistKm: 4.2, techParkDistKm: 1.4 },
  }),
  subject("P-102", "HSR Layout", -0.003, 0.002, {
    title: "#14, 5th Cross, Sector 2",
    address: "Sector 2, HSR Layout",
    type: "Independent floor", bhk: 2, bathrooms: 2, sqft: 1150, floor: 1, totalFloors: 3, ageYears: 5,
    furnishing: "Semi-furnished", parking: 1, amenities: ["Power backup", "Security"],
    notes: "Quiet cul-de-sac facing a BDA park. Walking distance to two CBSE schools.",
    loc: { streetType: "Quiet lane", floodRisk: "Low", nearestParkM: 140, parksWithin1km: 5, schoolRating: 8.8, nearestSchoolKm: 0.5, roadNoiseDb: 48, shopsWithin1km: 140, metroDistKm: 1.4 },
  }),
  subject("P-103", "Indiranagar", 0.002, 0.003, {
    title: "Flat 302, Silver Court",
    address: "100 Feet Road, Indiranagar",
    type: "Apartment", bhk: 2, bathrooms: 2, sqft: 1080, floor: 3, totalFloors: 5, ageYears: 12,
    furnishing: "Fully furnished", parking: 1, amenities: ["Lift", "Power backup", "Security"],
    notes: "Directly on 100 Feet Road, bedrooms face the road. Very close to pubs and the metro.",
    loc: { streetType: "Main road", floodRisk: "Low", roadNoiseDb: 75, distToMainRoadM: 0, nearestParkM: 900, parksWithin1km: 1, shopsWithin1km: 210, metroDistKm: 0.6, schoolRating: 7.6 },
  }),
  subject("P-104", "Sarjapur Road", 0.006, -0.004, {
    title: "Villa 22, Palm Meadows Enclave",
    address: "Wipro Corporate Road, Sarjapur Road",
    type: "Villa", bhk: 4, bathrooms: 4, sqft: 2450, floor: 0, totalFloors: 3, ageYears: 4,
    furnishing: "Unfurnished", parking: 2, amenities: ["Power backup", "Gym", "Swimming pool", "Clubhouse", "Security", "Kids play area"],
    notes: "Gated villa community. International school 900 m away; families are the target tenants.",
    loc: { streetType: "Quiet lane", floodRisk: "Low", schoolRating: 9.5, nearestSchoolKm: 0.9, nearestParkM: 250, parksWithin1km: 3, roadNoiseDb: 49, metroDistKm: 6.2 },
  }),
  subject("P-105", "Whitefield", -0.004, -0.002, {
    title: "Flat 905, Maple Heights",
    address: "ITPL Main Road, Whitefield",
    type: "Gated community", bhk: 2, bathrooms: 2, sqft: 1180, floor: 9, totalFloors: 14, ageYears: 3,
    furnishing: "Semi-furnished", parking: 1, amenities: ["Lift", "Power backup", "Gym", "Swimming pool", "Security"],
    notes: "Five minutes' walk to ITPL and the Purple Line metro. Popular with IT professionals.",
    loc: { streetType: "Arterial road", floodRisk: "Low", metroDistKm: 0.5, techParkDistKm: 0.8, roadNoiseDb: 63, schoolRating: 8.0 },
  }),
  subject("P-106", "Jayanagar", 0.001, -0.003, {
    title: "Flat 108, Lotus Apartments",
    address: "4th Block, Jayanagar",
    type: "Apartment", bhk: 1, bathrooms: 1, sqft: 640, floor: 1, totalFloors: 4, ageYears: 19,
    furnishing: "Unfurnished", parking: 0, amenities: ["Power backup"],
    notes: "Older building, no lift. Two minutes from 4th Block shopping complex and Jayanagar park.",
    loc: { streetType: "Residential street", floodRisk: "Low", shopsWithin1km: 220, parksWithin1km: 6, nearestParkM: 180, schoolRating: 8.7, roadNoiseDb: 57, metroDistKm: 0.9 },
  }),
];

export const subjectById = (id: string) => SUBJECTS.find((s) => s.id === id);
export const leaseById = (id: string) => LEASES.find((l) => l.id === id);
