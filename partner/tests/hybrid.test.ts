import { describe, it, expect } from "vitest";
import { creditDecision, creditPosition, parentOn, referralFromSearch, referralLink, runningBalance, sourceLabel } from "../src/lib/hybrid";
import { navFor } from "../src/lib/roles";

describe("hybrid distribution model", () => {
  it("credit: a Rs 2 lakh limit is inside policy, above the threshold needs Super Admin, above the cap is refused", () => {
    expect(creditDecision(200000, 30)).toEqual({ ok: true, needsApproval: false });
    expect(creditDecision(300000, 30).needsApproval).toBe(true);
    expect(creditDecision(600000, 30).ok).toBe(false);
    expect(creditDecision(100000, 90).ok).toBe(false);
  });
  it("credit: Rs 2,00,000 limit with Rs 75,000 outstanding leaves Rs 1,25,000 and flags an order that exceeds it", () => {
    const p = creditPosition(200000, 75000);
    expect(p.available).toBe(125000); expect(p.utilisationPct).toBe(37.5);
    expect(p.exceeds(125000)).toBe(false); expect(p.exceeds(125001)).toBe(true);
  });
  it("relationships are effective-dated: reassignment keeps who was responsible on any past date", () => {
    const rels = [
      { partner_id: "D1", parent_id: "DIST-A", started_on: "2026-01-01", ended_on: "2026-06-30" },
      { partner_id: "D1", parent_id: "DIST-B", started_on: "2026-07-01", ended_on: null },
    ];
    expect(parentOn(rels, "D1", "2026-03-15")).toBe("DIST-A");
    expect(parentOn(rels, "D1", "2026-08-01")).toBe("DIST-B");
    expect(parentOn(rels, "D1", "2025-12-31")).toBeNull();
  });
  it("referral link carries the distributor Partner ID and is read back upper-cased", () => {
    const l = referralLink("ELP-DST-0001"); expect(l).toContain("ref=ELP-DST-0001");
    expect(referralFromSearch("?type=DLR&ref=elp-dst-0001")).toBe("ELP-DST-0001");
    expect(referralFromSearch("")).toBe("");
  });
  it("order origin is labelled and defaults to direct", () => {
    expect(sourceLabel("distributor_generated")).toBe("Distributor-generated"); expect(sourceLabel(undefined)).toBe("Direct dealer order");
  });
  it("dealer ledger keeps a running balance that falls on payment", () => {
    const r = runningBalance([{ debit: 100000, credit: 0 }, { debit: 0, credit: 40000 }]);
    expect(r.map((x) => x.bal)).toEqual([100000, 60000]);
  });
  it("the distributor gets the business dashboard; dealers and staff do not", () => {
    expect(navFor("distributor").some((n) => n.key === "pbiz")).toBe(true);
    expect(navFor("dealer").some((n) => n.key === "pbiz")).toBe(false);
    expect(navFor("sales").some((n) => n.key === "pbiz")).toBe(false);
  });
});
