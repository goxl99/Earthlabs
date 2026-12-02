import { describe, it, expect } from "vitest";
import { latestByProduct, soldByProduct } from "../src/lib/stockReport";
const rows = [
  { sku: "SKU1", week_start: "2026-11-30", sold_units: 10, on_hand_units: 90 }, { sku: "SKU2", week_start: "2026-11-30", sold_units: 1000, on_hand_units: 4000 },
  { sku: "SKU1", week_start: "2026-11-23", sold_units: 5, on_hand_units: 100 }];
const names = { SKU1: "250 ML bottle", SKU2: "5 ML sachet" };
describe("weekly stock by product", () => {
  it("keeps bottles and sachets apart", () => { expect(latestByProduct(rows, names)).toEqual([{ sku: "SKU1", name: "250 ML bottle", sold: 10, hand: 90 }, { sku: "SKU2", name: "5 ML sachet", sold: 1000, hand: 4000 }]); });
  it("sums sold per product over the last weeks", () => { expect(soldByProduct(rows, names).find((x) => x.sku === "SKU1")?.sold).toBe(15); });
});
