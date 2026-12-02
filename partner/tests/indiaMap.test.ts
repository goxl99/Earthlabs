import { describe, it, expect } from "vitest";
import { TILES, layerValue, shade, tileFor, type StateRow } from "../src/lib/indiaMap";
const row = (o: Partial<StateRow>): StateRow => ({ state: "Gujarat", partners: 0, active: 0, distributors: 0, dealers: 0, open_applications: 0, orders_90d: 0, sales_90d: 0, ...o });
describe("india map", () => {
  it("gives every tile its own place", () => { const seen = new Set(Object.values(TILES).map((p) => p.join(","))); expect(seen.size).toBe(Object.keys(TILES).length); });
  it("matches state names loosely", () => { expect(tileFor("gujarat ")).toBe("Gujarat"); expect(tileFor("Andaman & Nicobar Islands")).toBe("Andaman and Nicobar Islands"); expect(tileFor("Atlantis")).toBeNull(); });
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
