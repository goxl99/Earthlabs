import { describe, it, expect } from "vitest";
import { suggestLayout, validate, allClusters, unassigned, fromRows, totalsFor, clusterOf, emptyTree } from "../src/lib/hierarchy";
import { DISTRICTS_BY_STATE, STATE_NAMES } from "../src/lib/indiaMap";

describe("territory hierarchy", () => {
  it("suggests a layout that places every district exactly once, for every state", () => {
    for (const s of STATE_NAMES) {
      const t = suggestLayout(s); const all = allClusters(t).flatMap((k) => k.districts);
      expect(all.length, s).toBe(new Set(DISTRICTS_BY_STATE[s].map((d) => d.n)).size); expect(new Set(all).size, s).toBe(all.length);
      expect(validate(s, t), s).toEqual([]); expect(unassigned(s, t), s).toEqual([]);
    }
  });
  it("gives a sensible shape for a big state and a small one", () => {
    const j = suggestLayout("Jharkhand"); expect(j.masters.length).toBeGreaterThanOrEqual(1); expect(allClusters(j).length).toBeGreaterThan(3);
    const c = suggestLayout("Chandigarh"); expect(allClusters(c)).toHaveLength(1); expect(c.masters).toHaveLength(1);
  });
  it("is the same every time", () => { expect(JSON.stringify(suggestLayout("Bihar"))).toBe(JSON.stringify(suggestLayout("Bihar"))); });
  it("catches duplicate names, a district in two clusters and a wrong district", () => {
    const t = { masters: [{ name: "M1", circles: [{ name: "C1", clusters: [{ name: "K1", districts: ["Ranchi"] }, { name: "k1", districts: ["Ranchi", "Atlantis"] }] }] }], loose_circles: [], loose_clusters: [] };
    const p = validate("Jharkhand", t).join(" | ");
    expect(p).toMatch(/Two clusters are called/); expect(p).toMatch(/Ranchi is in two clusters/); expect(p).toMatch(/Atlantis is not a district of Jharkhand/);
  });
  it("rebuilds the tree from database rows", () => {
    const nodes = [{ id: "m", state: "X", level: "master" as const, name: "Master", parent_id: null }, { id: "c", state: "X", level: "circle" as const, name: "Circle", parent_id: "m" }, { id: "k", state: "X", level: "cluster" as const, name: "Cluster", parent_id: "c" }, { id: "l", state: "X", level: "cluster" as const, name: "Loose", parent_id: null }];
    const t = fromRows(nodes, [{ state: "X", district: "Ranchi", cluster_id: "k" }, { state: "X", district: "Bokaro", cluster_id: "k" }]);
    expect(t.masters[0].circles[0].clusters[0].districts).toEqual(["Bokaro", "Ranchi"]); expect(t.loose_clusters[0].name).toBe("Loose");
    expect(clusterOf(t, "Ranchi")).toBe("Cluster"); expect(clusterOf(t, "Dumka")).toBeNull();
  });
  it("adds up potential for a group of districts", () => {
    const one = totalsFor("Jharkhand", ["Ranchi"]); const two = totalsFor("Jharkhand", ["Ranchi", "Bokaro"]);
    expect(one.districts).toBe(1); expect(two.lpd).toBeGreaterThan(one.lpd); expect(totalsFor("Jharkhand", ["Nowhere"]).districts).toBe(0);
    expect(validate("Jharkhand", emptyTree())).toEqual([]);
  });
});
