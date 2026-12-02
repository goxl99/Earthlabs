import { describe, it, expect } from "vitest";
import { IN_STATES, districtsOf, pickState, pickDistrict } from "@/lib/indiaPlaces";

describe("India places for forms", () => {
  it("lists every state and union territory with districts", () => {
    expect(IN_STATES.length).toBe(36); expect(IN_STATES).toContain("Maharashtra"); expect(districtsOf("Maharashtra").length).toBeGreaterThan(30);
  });
  it("uses the EarthLabs list for Gujarat", () => { expect(districtsOf("Gujarat")).toContain("Vadodara"); expect(districtsOf("Gujarat")).toContain("Gir Somnath"); });
  it("matches typed names, and falls back to the first district", () => {
    expect(pickState("gujarat")).toBe("Gujarat"); expect(pickState("Nowhere")).toBe("");
    expect(pickDistrict("Gujarat", "vadodara")).toBe("Vadodara"); expect(pickDistrict("Gujarat", "zzz")).toBe(districtsOf("Gujarat")[0]);
  });
});
