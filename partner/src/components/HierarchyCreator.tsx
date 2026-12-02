"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { INDIA, DISTRICTS_BY_STATE, fitBox, inL, districtLpd, dealersNeeded } from "@/lib/indiaMap";
import { askConfirm } from "@/lib/dialog";
import { Kpi } from "@/components/ui";
import { allClusters, circleDistricts, clusterOf, emptyTree, fromRows, masterDistricts, suggestLayout, totalsFor, unassigned, validate, type Circle, type Cluster, type DistrictRow, type NodeRow, type Tree } from "@/lib/hierarchy";

export const CLUSTER_COLOURS = ["#b2dcdd", "#ffdba7", "#d9e3bd", "#fcd3c5", "#b9cbe6", "#e9d5f0", "#f5c27a", "#c4d19a", "#cfe8ea", "#f4b9a4", "#dfe8f5", "#ebf3d8"];
export const colourOf = (t: Tree, district: string): string => { const ks = allClusters(t); const i = ks.findIndex((k) => k.districts.includes(district)); return i < 0 ? "#f1eee0" : CLUSTER_COLOURS[i % CLUSTER_COLOURS.length]; };

/** Design the territories of one state: master circles, circles and clusters, and which districts sit in each. Saves the whole state at once. */
export default function HierarchyCreator({ state, onClose, onSaved }: { state: string; onClose: () => void; onSaved: (t: Tree) => void }) {
  const [tree, setTree] = useState<Tree>(emptyTree()); const [loaded, setLoaded] = useState(false); const [active, setActive] = useState<string | null>(null);
  const [hov, setHov] = useState<string | null>(null); const [names, setNames] = useState<boolean | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ k: "ok" | "bad" | "note"; t: string } | null>(null); const [dirty, setDirty] = useState(false);
  const ds = DISTRICTS_BY_STATE[state] ?? []; const g = INDIA.states[state]; const vb = useMemo(() => fitBox(g.b, 1.2, 0.05), [g]); const tiny = ds.every((x) => x.d.length < 120);
  useEffect(() => { (async () => {
    const [a, b] = await Promise.all([supabase.from("territory_nodes").select("id,state,level,name,parent_id").eq("state", state), supabase.from("territory_districts").select("state,district,cluster_id").eq("state", state)]);
    if (a.error || b.error) setMsg({ k: "bad", t: (a.error ?? b.error)!.message }); else setTree(fromRows((a.data ?? []) as NodeRow[], (b.data ?? []) as DistrictRow[])); setLoaded(true);
  })(); }, [state]);
  const edit = (f: (t: Tree) => void) => { const t = structuredClone(tree); f(t); setTree(t); setDirty(true); setMsg(null); };
  const clusterRef = (t: Tree, name: string): Cluster | undefined => allClusters(t).find((k) => k.name === name);
  const problems = validate(state, tree); const free = unassigned(state, tree);
  const pick = (d: string) => { if (!active) return setMsg({ k: "note", t: "Choose a cluster on the right first, then click districts to put them in it." });
    edit((t) => { const k = clusterRef(t, active); if (!k) return; for (const o of allClusters(t)) o.districts = o.districts.filter((x) => x !== d || o === k); k.districts = k.districts.includes(d) ? k.districts.filter((x) => x !== d) : [...k.districts, d].sort(); }); };
  const uniq = (base: string, taken: string[]) => { let n = taken.length + 1, s = `${base} ${n}`; while (taken.map((x) => x.toLowerCase()).includes(s.toLowerCase())) s = `${base} ${++n}`; return s; };
  const rename = (kind: "m" | "c" | "k", from: string, to: string) => edit((t) => { for (const m of t.masters) { if (kind === "m" && m.name === from) m.name = to; for (const c of m.circles) { if (kind === "c" && c.name === from) c.name = to; for (const k of c.clusters) if (kind === "k" && k.name === from) k.name = to; } } for (const c of t.loose_circles) { if (kind === "c" && c.name === from) c.name = to; for (const k of c.clusters) if (kind === "k" && k.name === from) k.name = to; } for (const k of t.loose_clusters) if (kind === "k" && k.name === from) k.name = to; if (kind === "k" && active === from) setActive(to); });
  const circlesAll = (t: Tree): Circle[] => [...t.masters.flatMap((m) => m.circles), ...t.loose_circles];
  const addMaster = () => edit((t) => { t.masters.push({ name: uniq(`${state} master circle`, t.masters.map((m) => m.name)), circles: [] }); });
  const addCircle = (mi: number) => edit((t) => { t.masters[mi].circles.push({ name: uniq("Circle", circlesAll(t).map((c) => c.name)), clusters: [] }); });
  const addCluster = (ci: Circle) => edit((t) => { const c = circlesAll(t).find((x) => x.name === ci.name)!; const name = uniq("Cluster", allClusters(t).map((k) => k.name)); c.clusters.push({ name, districts: [] }); setActive(name); });
  const delMaster = (name: string) => edit((t) => { t.masters = t.masters.filter((m) => m.name !== name); });
  const delCircle = (name: string) => edit((t) => { for (const m of t.masters) m.circles = m.circles.filter((c) => c.name !== name); t.loose_circles = t.loose_circles.filter((c) => c.name !== name); });
  const delCluster = (name: string) => edit((t) => { for (const c of circlesAll(t)) c.clusters = c.clusters.filter((k) => k.name !== name); t.loose_clusters = t.loose_clusters.filter((k) => k.name !== name); if (active === name) setActive(null); });
  const moveCluster = (name: string, circle: string) => edit((t) => { const k = clusterRef(t, name); if (!k) return; const copy = { ...k, districts: [...k.districts] }; for (const c of circlesAll(t)) c.clusters = c.clusters.filter((x) => x.name !== name); t.loose_clusters = t.loose_clusters.filter((x) => x.name !== name); const to = circlesAll(t).find((c) => c.name === circle); (to ? to.clusters : t.loose_clusters).push(copy); });
  const moveCircle = (name: string, master: string) => edit((t) => { const c = circlesAll(t).find((x) => x.name === name); if (!c) return; const copy = { ...c, clusters: [...c.clusters] }; for (const m of t.masters) m.circles = m.circles.filter((x) => x.name !== name); t.loose_circles = t.loose_circles.filter((x) => x.name !== name); const to = t.masters.find((m) => m.name === master); (to ? to.circles : t.loose_circles).push(copy); });
  async function suggest() {
    if (allClusters(tree).length && !(await askConfirm("Replace your layout?", "A suggested layout replaces what is on screen. Nothing is saved until you press Save.", "Replace"))) return;
    setTree(suggestLayout(state)); setActive(null); setDirty(true); setMsg({ k: "note", t: "This is a first draft from the map: neighbouring districts grouped together. Rename, move or change anything, then Save." });
  }
  async function save() {
    if (problems.length) return setMsg({ k: "bad", t: problems[0] });
    setBusy(true); const { data, error } = await supabase.rpc("save_territory_hierarchy", { st: state, tree }); setBusy(false);
    if (error) return setMsg({ k: "bad", t: error.message });
    const r = data as { masters: number; circles: number; clusters: number; districts: number }; setDirty(false); onSaved(tree);
    setMsg({ k: "ok", t: `Saved: ${r.masters} master circle(s), ${r.circles} circle(s), ${r.clusters} cluster(s), ${r.districts} district(s).` });
  }
  async function close() { if (dirty && !(await askConfirm("Close without saving?", "Your changes to the layout are not saved yet.", "Close anyway"))) return; onClose(); }
  const tot = totalsFor(state, ds.map((d) => d.n)); const placed = tot.districts - free.length;
  const nodeNote = (names: string[]) => { const t = totalsFor(state, names); return `${t.districts} district${t.districts === 1 ? "" : "s"} · ${inL(t.lpd)} L/day · ${t.dealers} dealers`; };
  const circleSel = circlesAll(tree).map((c) => c.name);
  const clusterBlock = (k: Cluster) => (<div key={k.name} className="check" style={{ alignItems: "flex-start", background: active === k.name ? "#fff6df" : undefined, borderRadius: 8, padding: 6 }}>
    <i style={{ width: 14, height: 14, background: CLUSTER_COLOURS[allClusters(tree).findIndex((x) => x.name === k.name) % CLUSTER_COLOURS.length], border: "1px solid #c9d3cb", marginTop: 4, flex: "none" }} />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="acts"><input aria-label="Cluster name" value={k.name} onChange={(e) => rename("k", k.name, e.target.value)} style={{ flex: 1, minWidth: 120 }} /><button className={active === k.name ? "btn pri sm" : "btn sm"} onClick={() => setActive(active === k.name ? null : k.name)}>{active === k.name ? "Adding districts…" : "Add districts"}</button><button className="btn out sm" onClick={() => delCluster(k.name)} aria-label={`Delete cluster ${k.name}`}>Delete</button></div>
      <div className="mini">{nodeNote(k.districts)}</div>
      <div className="mini">{k.districts.length ? k.districts.join(", ") : "No districts yet. Click districts on the map."}</div>
      {circleSel.length > 0 && <label className="mini">Move to <select value={circlesAll(tree).find((c) => c.clusters.some((x) => x.name === k.name))?.name ?? ""} onChange={(e) => moveCluster(k.name, e.target.value)}><option value="">(no circle)</option>{circleSel.map((c) => <option key={c}>{c}</option>)}</select></label>}
    </div></div>);
  const circleBlock = (c: Circle, mi: number | null) => (<div key={c.name} className="hc-circle">
    <div className="acts"><b className="mini">Circle</b><input aria-label="Circle name" value={c.name} onChange={(e) => rename("c", c.name, e.target.value)} style={{ flex: 1, minWidth: 120 }} /><button className="btn sm" onClick={() => addCluster(c)}>+ Cluster</button><button className="btn out sm" onClick={() => delCircle(c.name)} aria-label={`Delete circle ${c.name}`}>Delete</button></div>
    <div className="mini">{nodeNote(circleDistricts(c))}</div>
    {tree.masters.length > 0 && <label className="mini">Move to <select value={mi === null ? "" : tree.masters[mi].name} onChange={(e) => moveCircle(c.name, e.target.value)}><option value="">(no master circle)</option>{tree.masters.map((m) => <option key={m.name}>{m.name}</option>)}</select></label>}
    {c.clusters.map(clusterBlock)}{c.clusters.length === 0 && <p className="mini">No clusters yet. Use + Cluster.</p>}</div>);
  const showNames = names ?? ds.length <= 14; const ks = allClusters(tree); const hasAny = ks.length > 0 || tree.masters.length > 0;
  const centroid = (k: Cluster) => { const pts = ds.filter((d) => k.districts.includes(d.n)); return pts.length ? { x: pts.reduce((a, d) => a + d.x, 0) / pts.length, y: pts.reduce((a, d) => a + d.y, 0) / pts.length } : null; };
  const hovD = hov ? ds.find((d) => d.n === hov) : null;
  const chipPick = (d: string) => pick(d);
  return (<div className="mod-bg" role="dialog" aria-modal="true" aria-label={`Territory and hierarchy creator for ${state}`} onClick={close}><div className="modal hc" onClick={(e) => e.stopPropagation()}>
    <header><div><h2 style={{ margin: 0 }}>Territory &amp; hierarchy creator · {state}</h2><div className="mini">Master circles → circles → clusters → districts. Nothing changes for partners until you save.</div></div><div className="sp" style={{ flex: 1 }} />{dirty && <span className="badge warn" style={{ whiteSpace: "nowrap" }}>Unsaved changes</span>}<button className="btn out sm" onClick={close}>Close</button></header>
    <div className="body hc-body">{!loaded ? <p className="mini">Loading…</p> : <div className="hc-grid">
      <div className="hc-map">
        <div className="hc-kpis"><Kpi label="Districts placed" value={`${placed} / ${tot.districts}`} note={free.length ? `${free.length} to place` : "all placed"} /><Kpi label="Clusters" value={ks.length} note={`${tree.masters.reduce((a, m) => a + m.circles.length, 0)} circles · ${tree.masters.length} master`} /><Kpi label="State potential" value={inL(tot.lpd)} note="litres a day" /><Kpi label="Dealers needed" value={inL(tot.dealers)} note={`${tot.districts} distributors`} /></div>
        <div className="mapwrap" style={{ padding: 6 }}><svg viewBox={vb.join(" ")} role="group" aria-label={`${state} districts coloured by cluster`} style={{ display: "block", width: "100%", height: "auto", maxHeight: "58vh", margin: "0 auto" }}>
          {ds.map((x, i) => { const inA = active ? clusterRef(tree, active)?.districts.includes(x.n) : false; return <path key={i} d={x.d} fill={colourOf(tree, x.n)} stroke={inA ? "#c89739" : hov === x.n ? "#13595a" : "#fff"} strokeWidth={inA ? 2.8 : hov === x.n ? 2.4 : 1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" style={{ cursor: "pointer", outline: "none" }} tabIndex={0} role="button" aria-label={`${x.n}: ${clusterOf(tree, x.n) ?? "not in a cluster"}`}
            onMouseEnter={() => setHov(x.n)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(x.n)} onBlur={() => setHov(null)} onClick={() => pick(x.n)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(x.n); } }}><title>{x.n}</title></path>; })}
          {tiny && ds.map((x, i) => <circle key={"c" + i} cx={x.x} cy={x.y} r={vb[2] / 60} fill={colourOf(tree, x.n)} stroke="#5d6f6b" strokeWidth={1.4} vectorEffect="non-scaling-stroke" style={{ cursor: "pointer" }} onClick={() => pick(x.n)}><title>{x.n}</title></circle>)}
          {showNames && ds.map((x, i) => <text key={"t" + i} x={x.x} y={x.y} fontSize={vb[2] / 70} textAnchor="middle" pointerEvents="none" fill="#314452" style={{ paintOrder: "stroke", stroke: "#fffcf2", strokeWidth: vb[2] / 300, fontWeight: 600 }}>{x.n}</text>)}
          {!showNames && ks.map((k) => { const c = centroid(k); return c ? <text key={"k" + k.name} x={c.x} y={c.y} fontSize={vb[2] / 55} textAnchor="middle" pointerEvents="none" fill="#13454a" style={{ paintOrder: "stroke", stroke: "#fffcf2", strokeWidth: vb[2] / 220, fontWeight: 800 }}>{k.name.replace(/ cluster$/, "")}</text> : null; })}
        </svg></div>
        <div className="row" style={{ marginTop: 6, flexWrap: "wrap" }}>
          <div className="mini" style={{ flex: 1, minHeight: 34 }}>{hovD ? <><b>{hovD.n}</b> · {inL(districtLpd(hovD))} L/day · {dealersNeeded(districtLpd(hovD))} dealers · {clusterOf(tree, hovD.n) ?? "not in a cluster yet"}</> : active ? <>Adding to <b>{active}</b>. Click a district to put it in, click again to take it out.</> : "Point at a district for its numbers. Choose a cluster on the right, then click districts to fill it."}</div>
          <label className="mini" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={showNames} onChange={(e) => setNames(e.target.checked)} /> District names</label></div>
        {free.length > 0 && <div style={{ marginTop: 8 }}><div className="mini"><b>Not in a cluster yet ({free.length})</b>{active ? ` · click to add to ${active}` : ""}</div><div className="acts" style={{ marginTop: 4 }}>{free.map((d) => <button key={d} className="btn out sm" onClick={() => chipPick(d)} onMouseEnter={() => setHov(d)} onMouseLeave={() => setHov(null)}>{d}</button>)}</div></div>}
      </div>
      <div className="hc-side">
        <div className="acts" style={{ marginBottom: 8 }}><button className="btn pri" onClick={suggest}>✦ Suggest a layout</button><button className="btn" onClick={addMaster}>+ Master circle</button></div>
        {!hasAny && <div className="note"><b>Start here</b><ol style={{ margin: "6px 0 0", paddingLeft: 18 }}><li>Press <b>Suggest a layout</b> for a first draft from the map, or <b>+ Master circle</b> to build it by hand.</li><li>Rename anything. To change a cluster, press <b>Add districts</b> on it and click districts on the map.</li><li>Press <b>Save hierarchy</b>. You can edit it again later.</li></ol></div>}
        {tree.masters.map((m, mi) => <div key={m.name} className="hc-node">
          <div className="acts"><b className="mini">Master circle</b><input aria-label="Master circle name" value={m.name} onChange={(e) => rename("m", m.name, e.target.value)} style={{ flex: 1, minWidth: 120 }} /><button className="btn sm" onClick={() => addCircle(mi)}>+ Circle</button><button className="btn out sm" onClick={() => delMaster(m.name)} aria-label={`Delete master circle ${m.name}`}>Delete</button></div>
          <div className="mini">{nodeNote(masterDistricts(m))}</div>
          {m.circles.map((c) => circleBlock(c, mi))}{m.circles.length === 0 && <p className="mini">No circles yet. Use + Circle.</p>}</div>)}
        {(tree.loose_circles.length > 0 || tree.loose_clusters.length > 0) && <div className="hc-node" style={{ borderStyle: "dashed" }}><b className="mini">Not placed in a higher level yet</b>{tree.loose_circles.map((c) => circleBlock(c, null))}{tree.loose_clusters.map(clusterBlock)}</div>}
      </div></div>}</div>
    <footer><div style={{ flex: 1, minWidth: 200 }}>{problems.length > 0 ? <span className="mini" style={{ color: "#b3372f" }}>{problems[0]}{problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}</span> : msg ? <span className="mini" style={{ color: msg.k === "bad" ? "#b3372f" : msg.k === "ok" ? "#1f7a4d" : undefined }}>{msg.t}</span> : <span className="mini">{dirty ? "Press Save to keep your changes." : "Everything is saved."}</span>}</div>
      <button className="btn out" onClick={close}>Close</button><button className="btn pri" disabled={busy || !dirty || problems.length > 0} onClick={save}>{busy ? "Saving…" : "Save hierarchy"}</button></footer>
  </div></div>);
}
