import GEO from "./indiaGeo.json";

/** Real India geography (36 states and union territories, 726 districts) in one drawing space, taken from the EarthLabs Territory Explorer.
 *  `o` is the merged outline of a state; each district has its own outline `d`. This is reference data, not business data. */
export type GeoState = { b: [number, number, number, number]; n: number; x: number; y: number; o: string };
/** `p` = Census 2011 population, `u` = urban share of households, `f` = c (census) / p (cut from a parent district) / e (estimated). */
export type GeoDistrict = { n: string; s: string; d: string; x: number; y: number; p: number; u: number; f: "c" | "p" | "e" };
export const INDIA = GEO as unknown as { viewBox: [number, number, number, number]; states: Record<string, GeoState>; districts: GeoDistrict[] };
export const STATE_NAMES = Object.keys(INDIA.states).sort((a, b) => a.localeCompare(b));
export const DISTRICTS_BY_STATE: Record<string, GeoDistrict[]> = (() => { const m: Record<string, GeoDistrict[]> = {}; for (const d of INDIA.districts) (m[d.s] ??= []).push(d); return m; })();


/** Demand model, the same as the Gujarat coverage figures: Census 2011 population grown 1.1% a year to 2026, 80% can buy, 10% rural and 30% urban buy rate, 10 ml per buyer per day.
 *  One dealer serves about 50 litres a day and each district needs one distributor. A planning estimate, not a forecast. */
export const POT = { growth: Math.pow(1.011, 15), elig: 0.8, rural: 0.1, urban: 0.3, ml: 10, perDealer: 50, daysMonth: 25 };
export const districtLpd = (d: GeoDistrict): number => d.p * POT.growth * POT.elig * (d.u * POT.urban + (1 - d.u) * POT.rural) * POT.ml / 1000;
export const dealersNeeded = (lpd: number): number => Math.ceil(lpd / POT.perDealer);
export type Potential = { lpd: number; month: number; districts: number; dealers: number; distributors: number; approx: number };
export function potentialOf(ds: GeoDistrict[]): Potential {
  const lpd = ds.reduce((a, d) => a + districtLpd(d), 0);
  return { lpd, month: lpd * POT.daysMonth, districts: ds.length, dealers: ds.reduce((a, d) => a + dealersNeeded(districtLpd(d)), 0), distributors: ds.length, approx: ds.filter((d) => d.f !== "c").length };
}
export const STATE_POT: Record<string, Potential> = Object.fromEntries(Object.keys(INDIA.states).map((s) => [s, potentialOf(DISTRICTS_BY_STATE[s] ?? [])]));
export const INDIA_POT: Potential = potentialOf(INDIA.districts);
/** Compact litres a day for a map label: 1,09,261 becomes 109k. */
export const fmtLpd = (v: number): string => (v >= 100000 ? Math.round(v / 1000) + "k" : v >= 10000 ? (v / 1000).toFixed(1).replace(/\.0$/, "") + "k" : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(Math.round(v)));
export const inL = (n: number): string => Math.round(n).toLocaleString("en-IN");

export type StateRow = { state: string; partners: number; active: number; distributors: number; dealers: number; open_applications: number; orders_90d: number; sales_90d: number };
export type Layer = "potential" | "partners" | "distributors" | "dealers" | "applications" | "orders" | "gaps";
export const LAYERS: { key: Layer; label: string; note: string }[] = [
  { key: "potential", label: "Potential (litres / day)", note: "Estimated hand wash demand in litres a day, from Census 2011 population grown to 2026" },
  { key: "partners", label: "Active partners", note: "Every active distributor and dealer" },
  { key: "distributors", label: "Distributors", note: "Active distributors" },
  { key: "dealers", label: "Dealers", note: "Active dealers" },
  { key: "applications", label: "Open applications", note: "Waiting for EarthLabs approval" },
  { key: "orders", label: "Orders, last 90 days", note: "EarthLabs orders placed" },
  { key: "gaps", label: "Coverage gaps", note: "States with dealers or applications but no distributor" },
];
export function layerValue(r: StateRow | undefined, layer: Layer, state?: string): number {
  if (layer === "potential") return state ? Math.round(STATE_POT[state]?.lpd ?? 0) : 0;
  if (!r) return 0;
  switch (layer) {
    case "partners": return r.active; case "distributors": return r.distributors; case "dealers": return r.dealers;
    case "applications": return r.open_applications; case "orders": return r.orders_90d;
    case "gaps": return r.distributors === 0 && (r.dealers > 0 || r.open_applications > 0) ? r.dealers + r.open_applications : 0;
  }
}
/** Shade 0..4 from the value relative to the largest value on the map. 0 is always "none". */
export function shade(v: number, max: number): number { if (v <= 0 || max <= 0) return 0; return Math.min(4, Math.max(1, Math.ceil((v / max) * 4))); }

export function normalizeState(s: string): string { return s.trim().replace(/\s+/g, " ").replace(/&/g, "and").toLowerCase(); }
const ALIASES: Record<string, string> = {
  "orissa": "Odisha", "uttaranchal": "Uttarakhand", "pondicherry": "Puducherry", "nct of delhi": "Delhi", "new delhi": "Delhi", "delhi ncr": "Delhi",
  "andaman and nicobar": "Andaman and Nicobar Islands", "andaman and nicobar island": "Andaman and Nicobar Islands", "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman and diu": "Dadra and Nagar Haveli and Daman and Diu", "jammu and kashmir ut": "Jammu and Kashmir", "j and k": "Jammu and Kashmir", "jk": "Jammu and Kashmir",
};
const BY_NORM: Record<string, string> = { ...Object.fromEntries(STATE_NAMES.map((k) => [normalizeState(k), k])), ...ALIASES_NORMALISED() };
function ALIASES_NORMALISED() { return Object.fromEntries(Object.entries(ALIASES).map(([k, v]) => [normalizeState(k), v])); }
/** Maps a state as typed in the database to the map's state name; null when it is not a known state. */
export const stateFor = (s: string | null | undefined): string | null => (s ? BY_NORM[normalizeState(s)] ?? null : null);

/** Adds up database rows that belong to the same map state (spelling variants such as "Orissa" and "Odisha"). */
export function rollup(rows: StateRow[]): { byState: Record<string, StateRow>; unknown: string[] } {
  const byState: Record<string, StateRow> = {}; const unknown: string[] = [];
  for (const r of rows) {
    const k = stateFor(r.state); if (!k) { unknown.push(r.state); continue; }
    const m = byState[k]; byState[k] = m ? { ...m, partners: m.partners + r.partners, active: m.active + r.active, distributors: m.distributors + r.distributors, dealers: m.dealers + r.dealers, open_applications: m.open_applications + r.open_applications, orders_90d: m.orders_90d + r.orders_90d, sales_90d: m.sales_90d + r.sales_90d } : { ...r, state: k };
  }
  return { byState, unknown };
}

/** A view box that frames a rectangle with a little padding and the given width / height ratio. */
export function fitBox(b: [number, number, number, number], ratio = 1.2, padFrac = 0.06): [number, number, number, number] {
  let w = b[2] - b[0], h = b[3] - b[1]; const pad = Math.max(w, h) * padFrac; let x = b[0] - pad, y = b[1] - pad; w += pad * 2; h += pad * 2;
  if (w / h < ratio) { const nw = h * ratio; x -= (nw - w) / 2; w = nw; } else { const nh = w / ratio; y -= (nh - h) / 2; h = nh; }
  return [x, y, w, h];
}
/** The whole of India, framed. */
export const INDIA_BOX: [number, number, number, number] = (() => {
  const bs = Object.values(INDIA.states).map((s) => s.b); return fitBox([Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))], 0.92, 0.02);
})();

export const normalizeDistrict = (s: string): string => s.trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
/** Finds the map district for a name typed in the database, within one state; null when there is no match. */
export function districtFor(state: string, name: string | null | undefined): string | null {
  if (!name) return null; const k = normalizeDistrict(name);
  return (DISTRICTS_BY_STATE[state] ?? []).find((d) => normalizeDistrict(d.n) === k)?.n ?? null;
}
export type DistrictCount = { active: number; pending: number; applicants: number };
/** Partners and applicants per map district inside one state. Anything that does not match a district is returned in `unmatched`. */
export function districtCounts(state: string, partners: { state?: string | null; district: string; status: string }[], apps: { state?: string | null; district: string; status: string }[]): { counts: Record<string, DistrictCount>; unmatched: number } {
  const counts: Record<string, DistrictCount> = {}; let unmatched = 0;
  const get = (n: string) => (counts[n] ??= { active: 0, pending: 0, applicants: 0 });
  for (const p of partners) { if (stateFor(p.state) !== state || p.status === "Terminated") continue; const d = districtFor(state, p.district); if (!d) { unmatched++; continue; } if (p.status === "Active") get(d).active++; else get(d).pending++; }
  for (const a of apps) { if (stateFor(a.state) !== state || a.status === "Rejected") continue; const d = districtFor(state, a.district); if (!d) { unmatched++; continue; } get(d).applicants++; }
  return { counts, unmatched };
}
