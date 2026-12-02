import { describe, it, expect } from "vitest";
import { potentialForDistrict, potentialForState, potentialForIndia } from "@/lib/indiaPotentialCalc";

describe("potential for every state and district", () => {
  it("matches the Gujarat figure for Ahmedabad", () => { expect(Math.round(potentialForDistrict("Gujarat", "Ahmedabad")!.lpd)).toBe(17467); });
  it("covers a district outside Gujarat", () => { const d = potentialForDistrict("Bihar", "Araria")!; expect(d.lpd).toBeGreaterThan(0); expect(d.dealers).toBeGreaterThan(0); });
  it("adds districts into states and India", () => {
    expect(potentialForState("Gujarat")!.districts).toBeGreaterThan(30); expect(Math.round(potentialForIndia().lpd)).toBeGreaterThan(1_800_000);
    expect(potentialForIndia().lpd).toBeGreaterThan(potentialForState("Bihar")!.lpd);
  });
});
