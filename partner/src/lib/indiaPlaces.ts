import NAMES from "./indiaDistrictNames.json";
import { DISTRICTS } from "./districts";

/** Light list of every Indian state / UT and its districts (no map data), for forms. */
export const IN_STATES: string[] = Object.keys(NAMES as Record<string, string[]>).sort((a, b) => a.localeCompare(b));
/** Districts for a state. Gujarat keeps the EarthLabs territory list so it matches coverage and potential figures. */
export function districtsOf(state: string): string[] {
  if (state === "Gujarat") return DISTRICTS;
  return (NAMES as Record<string, string[]>)[state] ?? [];
}
/** Matches a state typed in the database to the list; "" when unknown. */
export function pickState(s: string | null | undefined): string {
  const k = (s ?? "").trim().toLowerCase(); return IN_STATES.find((x) => x.toLowerCase() === k) ?? "";
}
export function pickDistrict(state: string, d: string | null | undefined): string {
  const k = (d ?? "").trim().toLowerCase(); const l = districtsOf(state); return l.find((x) => x.toLowerCase() === k) ?? l[0] ?? "";
}
