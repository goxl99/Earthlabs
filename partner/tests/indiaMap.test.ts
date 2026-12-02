import { describe, it, expect } from "vitest";
import { INDIA, STATE_NAMES, DISTRICTS_BY_STATE, INDIA_BOX, layerValue, shade, stateFor, rollup, fitBox, districtFor, districtCounts, type StateRow } from "../src/lib/indiaMap";
const row = (o: Partial<StateRow>): StateRow => ({ state: "Gujarat", partners: 0, active: 0, distributors: 0, dealers: 0, open_applications: 0, orders_90d: 0, sales_90d: 0, ...o });
describe("india geography", () => {
  it("has every state and union territory with an outline", () => {
    expect(STATE_NAMES.length).toBe(36);
    for (const s of STATE_NAMES) { expect(INDIA.states[s].o.startsWith("M")).toBe(true); expect(INDIA.states[s].n).toBeGreaterThan(0); }
  });
  it("puts every district in a known state, and Gujarat has its 34", () => {
    for (const d of INDIA.districts) expect(INDIA.states[d.s]).toBeDefined();
    expect(INDIA.districts.length).toBe(726); expect(DISTRICTS_BY_STATE["Gujarat"].length).toBe(34);
    expect(Object.values(DISTRICTS_BY_STATE).reduce((a, l) => a + l.length, 0)).toBe(726);
  });
  it("frames India in a sensible box", () => { expect(INDIA_BOX[2]).toBeGreaterThan(900); expect(INDIA_BOX[3]).toBeGreaterThan(900); });
  it("frames a state to the requested shape", () => { const [, , w, h] = fitBox(INDIA.states["Goa"].b, 1.25); expect(w / h).toBeCloseTo(1.25, 2); });
});
describe("state and district names", () => {
  it("matches state names loosely", () => {
    expect(stateFor("gujarat ")).toBe("Gujarat"); expect(stateFor("Andaman & Nicobar Islands")).toBe("Andaman and Nicobar Islands");
    expect(stateFor("Orissa")).toBe("Odisha"); expect(stateFor("NCT of Delhi")).toBe("Delhi"); expect(stateFor("Atlantis")).toBeNull(); expect(stateFor(null)).toBeNull();
  });
  it("matches district names loosely inside the right state", () => { expect(districtFor("Gujarat", " vadodara ")).toBe("Vadodara"); expect(districtFor("Gujarat", "Pune")).toBeNull(); expect(districtFor("Maharashtra", "Pune")).toBe("Pune"); });
  it("counts partners and applicants per district and reports what it could not place", () => {
    const { counts, unmatched } = districtCounts("Maharashtra",
      [{ state: "Maharashtra", district: "Pune", status: "Active" }, { state: "Maharashtra", district: "pune", status: "Agreement Pending" }, { state: "Gujarat", district: "Surat", status: "Active" }, { state: "Maharashtra", district: "Nowhereville", status: "Active" }, { state: "Maharashtra", district: "Pune", status: "Terminated" }],
      [{ state: "Maharashtra", district: "Pune", status: "Documents submitted" }, { state: "Maharashtra", district: "Pune", status: "Rejected" }]);
    expect(counts["Pune"]).toEqual({ active: 1, pending: 1, applicants: 1 }); expect(unmatched).toBe(1);
  });
});
describe("map layers", () => {
  it("adds up database rows that spell the same state differently", () => {
    const r = rollup([row({ state: "Odisha", active: 2 }), row({ state: "Orissa", active: 3 }), row({ state: "Atlantis", active: 9 })]);
    expect(r.byState["Odisha"].active).toBe(5); expect(r.unknown).toEqual(["Atlantis"]);
  });
  it("shades from none to four", () => { expect(shade(0, 10)).toBe(0); expect(shade(1, 10)).toBe(1); expect(shade(10, 10)).toBe(4); expect(shade(5, 0)).toBe(0); });
  it("flags a coverage gap only when there is demand and no distributor", () => {
    expect(layerValue(row({ dealers: 3, distributors: 0 }), "gaps")).toBe(3);
    expect(layerValue(row({ dealers: 3, distributors: 1 }), "gaps")).toBe(0);
    expect(layerValue(row({}), "gaps")).toBe(0);
    expect(layerValue(row({ open_applications: 2 }), "gaps")).toBe(2);
    expect(layerValue(undefined, "partners")).toBe(0);
  });
  it("reads each layer", () => { const r = row({ active: 5, distributors: 1, dealers: 4, open_applications: 2, orders_90d: 9 }); expect(layerValue(r, "partners")).toBe(5); expect(layerValue(r, "orders")).toBe(9); expect(layerValue(r, "applications")).toBe(2); });
});

import { STATE_POT, INDIA_POT, districtLpd, dealersNeeded, fmtLpd } from "@/lib/indiaMap";
import { buildStateContext } from "@/lib/territoryAi";
describe("potential volume", () => {
  it("Gujarat matches the existing coverage figures", () => {
    expect(Math.round(STATE_POT.Gujarat.lpd)).toBe(109261);
    expect(STATE_POT.Gujarat.dealers).toBe(2203);
    expect(STATE_POT.Gujarat.distributors).toBe(34);
  });
  it("every state has a potential and India is the sum", () => {
    expect(Object.keys(STATE_POT)).toHaveLength(36);
    expect(Object.values(STATE_POT).every((p) => p.lpd > 0)).toBe(true);
    expect(Math.round(INDIA_POT.lpd)).toBe(Math.round(Object.values(STATE_POT).reduce((a, p) => a + p.lpd, 0)));
    expect(INDIA_POT.districts).toBe(726);
  });
  it("potential layer reads the state, not the partner rows", () => {
    expect(layerValue(undefined, "potential", "Gujarat")).toBe(Math.round(STATE_POT.Gujarat.lpd));
    expect(layerValue(undefined, "potential")).toBe(0);
  });
  it("dealer need and label helpers", () => { expect(dealersNeeded(50)).toBe(1); expect(dealersNeeded(50.1)).toBe(2); expect(fmtLpd(109261)).toBe("109k"); expect(fmtLpd(850)).toBe("850"); expect(districtLpd(INDIA.districts[0])).toBeGreaterThan(0); });
  it("AI context for a state outside Gujarat lists the top districts and counts partners", () => {
    const c = buildStateContext("Jharkhand", [{ state: "Jharkhand", district: "Ranchi", status: "Active", type_code: "DST" }, { state: "Gujarat", district: "Surat", status: "Active", type_code: "DLR" }]);
    expect(c.scope).toBe("Jharkhand"); expect(c.areas.length).toBeLessThanOrEqual(12);
    expect(c.areas[0].potentialLpd).toBeGreaterThanOrEqual(c.areas[1].potentialLpd);
    expect(c.totals.onboardedDistributors).toBe(1); expect(c.totals.potentialLpd).toBeGreaterThan(0);
  });
});
