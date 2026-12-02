import { DISTRICTS_BY_STATE, districtLpd, dealersNeeded, type GeoDistrict } from "@/lib/indiaMap";

/** Territory hierarchy for one state: master circle > circle > cluster > districts. Same shape as Gujarat's built-in one. */
export type Cluster = { name: string; districts: string[] };
export type Circle = { name: string; clusters: Cluster[] };
export type Master = { name: string; circles: Circle[] };
export type Tree = { masters: Master[]; loose_circles: Circle[]; loose_clusters: Cluster[] };
export const emptyTree = (): Tree => ({ masters: [], loose_circles: [], loose_clusters: [] });

export type NodeRow = { id: string; state: string; level: "master" | "circle" | "cluster"; name: string; parent_id: string | null };
export type DistrictRow = { state: string; district: string; cluster_id: string };

/** Rebuilds the tree from the two database tables. */
export function fromRows(nodes: NodeRow[], ds: DistrictRow[]): Tree {
  const kids = (id: string | null, level: NodeRow["level"]) => nodes.filter((n) => n.level === level && n.parent_id === id).sort((a, b) => a.name.localeCompare(b.name));
  const cluster = (n: NodeRow): Cluster => ({ name: n.name, districts: ds.filter((d) => d.cluster_id === n.id).map((d) => d.district).sort() });
  const circle = (n: NodeRow): Circle => ({ name: n.name, clusters: kids(n.id, "cluster").map(cluster) });
  return { masters: kids(null, "master").map((m) => ({ name: m.name, circles: kids(m.id, "circle").map(circle) })), loose_circles: kids(null, "circle").map(circle), loose_clusters: kids(null, "cluster").map(cluster) };
}

export const allClusters = (t: Tree): Cluster[] => [...t.masters.flatMap((m) => m.circles.flatMap((c) => c.clusters)), ...t.loose_circles.flatMap((c) => c.clusters), ...t.loose_clusters];
/** Which cluster a district sits in (name), or null. */
export const clusterOf = (t: Tree, district: string): string | null => allClusters(t).find((k) => k.districts.includes(district))?.name ?? null;

/** Litres a day, dealers needed and districts for any group of district names in one state. */
export function totalsFor(state: string, names: string[]): { districts: number; lpd: number; dealers: number } {
  const want = new Set(names); const ds = (DISTRICTS_BY_STATE[state] ?? []).filter((d) => want.has(d.n)); // a few union territories draw one name as two shapes: both count
  return { districts: new Set(ds.map((d) => d.n)).size, lpd: ds.reduce((a, d) => a + districtLpd(d), 0), dealers: ds.reduce((a, d) => a + dealersNeeded(districtLpd(d)), 0) };
}
export const circleDistricts = (c: Circle) => c.clusters.flatMap((k) => k.districts);
export const masterDistricts = (m: Master) => m.circles.flatMap(circleDistricts);
export const unassigned = (state: string, t: Tree): string[] => { const used = new Set(allClusters(t).flatMap((k) => k.districts)); return [...new Set((DISTRICTS_BY_STATE[state] ?? []).map((d) => d.n))].filter((n) => !used.has(n)); };

/** Problems that stop a save. Empty list = fine. */
export function validate(state: string, t: Tree): string[] {
  const out: string[] = []; const valid = new Set((DISTRICTS_BY_STATE[state] ?? []).map((d) => d.n));
  const names = (label: string, list: string[]) => { const seen = new Set<string>(); for (const n of list) { const k = n.trim().toLowerCase(); if (k.length < 2) out.push(`A ${label} needs a name of at least 2 characters.`); else if (seen.has(k)) out.push(`Two ${label}s are called "${n.trim()}".`); seen.add(k); } };
  names("master circle", t.masters.map((m) => m.name));
  names("circle", [...t.masters.flatMap((m) => m.circles), ...t.loose_circles].map((c) => c.name));
  names("cluster", allClusters(t).map((k) => k.name));
  const seen = new Set<string>(); for (const d of allClusters(t).flatMap((k) => k.districts)) { if (!valid.has(d)) out.push(`${d} is not a district of ${state}.`); if (seen.has(d)) out.push(`${d} is in two clusters.`); seen.add(d); }
  return [...new Set(out)];
}

/** Plain k-means on map positions, seeded from the points furthest apart so the result is always the same. */
function kmeans(pts: { x: number; y: number; w: number }[], k: number): number[] {
  const n = pts.length; k = Math.max(1, Math.min(k, n)); if (k === 1) return pts.map(() => 0);
  const cs: { x: number; y: number }[] = [{ x: pts.reduce((a, p) => (p.w > a.w ? p : a), pts[0]).x, y: pts.reduce((a, p) => (p.w > a.w ? p : a), pts[0]).y }];
  while (cs.length < k) { let best = 0, bd = -1; pts.forEach((p, i) => { const d = Math.min(...cs.map((c) => (c.x - p.x) ** 2 + (c.y - p.y) ** 2)); if (d > bd) { bd = d; best = i; } }); cs.push({ x: pts[best].x, y: pts[best].y }); }
  let asg = pts.map(() => 0);
  for (let it = 0; it < 25; it++) {
    asg = pts.map((p) => { let bi = 0, bd = Infinity; cs.forEach((c, i) => { const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; });
    cs.forEach((c, i) => { const m = pts.filter((_, j) => asg[j] === i); if (m.length) { const w = m.reduce((a, p) => a + p.w, 0) || 1; c.x = m.reduce((a, p) => a + p.x * p.w, 0) / w; c.y = m.reduce((a, p) => a + p.y * p.w, 0) / w; } });
  }
  return asg;
}

/** A first draft of the hierarchy from the map: neighbouring districts form clusters of about `size` districts, clusters form circles
 *  (about 3 clusters each), circles form master circles (about 4 circles each). Staff then adjust it by hand. */
export function suggestLayout(state: string, size = 4): Tree {
  const raw = DISTRICTS_BY_STATE[state] ?? []; if (!raw.length) return emptyTree();
  const ds = [...new Map(raw.map((d) => [d.n, d])).values()]; // one entry per district name
  const lpd = (d: GeoDistrict) => Math.max(1, districtLpd(d));
  const ka = kmeans(ds.map((d) => ({ x: d.x, y: d.y, w: lpd(d) })), Math.max(1, Math.round(ds.length / size)));
  const groups = [...new Set(ka)].map((g) => ds.filter((_, i) => ka[i] === g)).filter((g) => g.length);
  const clusters = groups.map((g) => { const top = g.reduce((a, d) => (lpd(d) > lpd(a) ? d : a), g[0]); const w = g.reduce((a, d) => a + lpd(d), 0);
    return { name: `${top.n} cluster`, districts: g.map((d) => d.n).sort(), x: g.reduce((a, d) => a + d.x * lpd(d), 0) / w, y: g.reduce((a, d) => a + d.y * lpd(d), 0) / w, w, top: top.n }; });
  const ca = kmeans(clusters.map((c) => ({ x: c.x, y: c.y, w: c.w })), Math.max(1, Math.round(clusters.length / 3)));
  const circleGroups = [...new Set(ca)].map((g) => clusters.filter((_, i) => ca[i] === g)).filter((g) => g.length);
  const circles = circleGroups.map((g) => { const top = g.reduce((a, c) => (c.w > a.w ? c : a), g[0]); const w = g.reduce((a, c) => a + c.w, 0);
    return { name: `${top.top} circle`, clusters: g.map((c) => ({ name: c.name, districts: c.districts })), x: g.reduce((a, c) => a + c.x * c.w, 0) / w, y: g.reduce((a, c) => a + c.y * c.w, 0) / w, w }; });
  const ma = kmeans(circles.map((c) => ({ x: c.x, y: c.y, w: c.w })), circles.length <= 4 ? 1 : Math.round(circles.length / 4));
  const masterGroups = [...new Set(ma)].map((g) => circles.filter((_, i) => ma[i] === g)).filter((g) => g.length);
  const masters = masterGroups.map((g, i) => ({ name: masterGroups.length === 1 ? `${state} master circle` : `${state} master circle ${i + 1}`, circles: g.map((c) => ({ name: c.name, clusters: c.clusters })) }));
  return { masters, loose_circles: [], loose_clusters: [] };
}
