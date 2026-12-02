import { describe, it, expect } from "vitest";
import { dealerActions, isLowStock, parseItems, pendingUnits, suggestReorder, creditDecision, creditPosition, parentOn, referralFromSearch, referralLink, runningBalance, sourceLabel } from "../src/lib/hybrid";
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
    const l = referralLink("ELP-DST-0001"); expect(l).toContain("ref=ELP-DST-0001"); expect(referralLink("ELP-DST-0001", "abc123def456")).toContain("&inv=abc123def456");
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
  it("dealer orders: the distributor drives the flow and partial dispatch tracks pending units (1,000 ordered: 400 then 300 leaves 300)", () => {
    expect(dealerActions("Submitted")).toEqual(["accept", "reject"]);
    expect(dealerActions("Partly Delivered")).toEqual(["dispatch"]);
    expect(dealerActions("Completed")).toEqual([]);
    expect(pendingUnits(1000, 400)).toBe(600); expect(pendingUnits(1000, 700)).toBe(300); expect(pendingUnits(1000, 1000)).toBe(0);
  });
  it("distributor stock: low-stock flag and reorder suggestion", () => {
    expect(isLowStock(40, 50)).toBe(true); expect(isLowStock(51, 50)).toBe(false); expect(isLowStock(0, 0)).toBe(false);
    expect(suggestReorder(40, 50)).toBe(60); expect(suggestReorder(500, 50)).toBe(0);
  });
  it("distributor order-for-dealer text is parsed safely", () => {
    expect(parseItems("A=2, B=5\nC=0, =3, D=x")).toEqual([{ sku: "A", cartons: 2 }, { sku: "B", cartons: 5 }]);
  });
});
