/** India as a tile grid: each state or union territory is one tile in roughly its geographic place. Used by the India map screen. */
export const TILES: Record<string, [number, number]> = {
  "Jammu and Kashmir": [3, 0], "Ladakh": [4, 0], "Himachal Pradesh": [3, 1], "Punjab": [2, 1], "Uttarakhand": [4, 1], "Haryana": [3, 2], "Delhi": [4, 2], "Chandigarh": [2, 2],
  "Rajasthan": [2, 3], "Uttar Pradesh": [4, 3], "Bihar": [6, 3], "Sikkim": [7, 2], "Arunachal Pradesh": [9, 2], "Nagaland": [9, 3], "Assam": [8, 3], "Meghalaya": [8, 4], "Manipur": [9, 4], "Mizoram": [9, 5], "Tripura": [8, 5],
  "Gujarat": [1, 4], "Madhya Pradesh": [3, 4], "Chhattisgarh": [4, 5], "Jharkhand": [5, 4], "West Bengal": [7, 4], "Odisha": [5, 5],
  "Maharashtra": [2, 5], "Telangana": [3, 6], "Andhra Pradesh": [4, 7], "Goa": [1, 6], "Karnataka": [2, 7], "Puducherry": [4, 8], "Tamil Nadu": [3, 8], "Kerala": [2, 8],
  "Dadra and Nagar Haveli and Daman and Diu": [1, 5], "Lakshadweep": [1, 8], "Andaman and Nicobar Islands": [7, 7],
};
export type StateRow = { state: string; partners: number; active: number; distributors: number; dealers: number; open_applications: number; orders_90d: number; sales_90d: number };
export type Layer = "partners" | "distributors" | "dealers" | "applications" | "orders" | "gaps";
export const LAYERS: { key: Layer; label: string; note: string }[] = [
  { key: "partners", label: "Active partners", note: "Every active distributor and dealer" },
  { key: "distributors", label: "Distributors", note: "Active distributors" },
  { key: "dealers", label: "Dealers", note: "Active dealers" },
  { key: "applications", label: "Open applications", note: "Waiting for EarthLabs approval" },
  { key: "orders", label: "Orders, last 90 days", note: "EarthLabs orders placed" },
  { key: "gaps", label: "Coverage gaps", note: "States with applications or dealers but no distributor" },
];
export function layerValue(r: StateRow | undefined, layer: Layer): number {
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
const BY_NORM = Object.fromEntries(Object.keys(TILES).map((k) => [normalizeState(k), k]));
/** Maps a state name as typed in the database to a tile name; null when it is not a known state. */
export const tileFor = (s: string): string | null => BY_NORM[normalizeState(s)] ?? null;
