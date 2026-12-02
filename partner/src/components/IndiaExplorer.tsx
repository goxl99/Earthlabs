"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge, Kpi } from "@/components/ui";
import { allClusters, circleDistricts, masterDistricts, totalsFor, type Tree } from "@/lib/hierarchy";
import { colourOf, CLUSTER_COLOURS } from "@/components/HierarchyCreator";
import { INDIA, INDIA_BOX, DISTRICTS_BY_STATE, LAYERS, layerValue, shade, rollup, fitBox, districtCounts, stateFor, STATE_POT, INDIA_POT, POT, districtLpd, dealersNeeded, fmtLpd, inL, type Layer, type StateRow } from "@/lib/indiaMap";

const FILL = ["#eceee6", "#cfe3d2", "#9ccaa5", "#5fa874", "#2e7d4f"];
const GAPFILL = ["#eceee6", "#f7d9d4", "#efb3a9", "#e07f72", "#b3372f"];
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** The whole of India. Click a state to open its map. */
export function IndiaView({ rows, onOpen }: { rows: StateRow[]; onOpen: (state: string) => void }) {
  const [layer, setLayer] = useState<Layer>("potential"); const [hover, setHover] = useState<string | null>(null);
  const { byState, unknown } = useMemo(() => rollup(rows), [rows]);
  const names = Object.keys(INDIA.states);
  const val = (s: string) => layerValue(byState[s], layer, s); const show = (v: number) => (layer === "potential" ? fmtLpd(v) : String(v));
  const max = Math.max(0, ...names.map(val));
  const L = LAYERS.find((l) => l.key === layer)!; const palette = layer === "gaps" ? GAPFILL : FILL;
  const tot = Object.values(byState).reduce((a, r) => ({ active: a.active + r.active, dst: a.dst + r.distributors, dlr: a.dlr + r.dealers, apps: a.apps + r.open_applications, orders: a.orders + r.orders_90d, sales: a.sales + r.sales_90d }), { active: 0, dst: 0, dlr: 0, apps: 0, orders: 0, sales: 0 });
  const ranked = names.map((s) => [s, val(s)] as const).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const sel = hover ? byState[hover] : undefined;
  return (<><div className="grid g21" style={{ alignItems: "start" }}>
    <div>
      <div className="acts" style={{ marginBottom: 10 }} role="group" aria-label="Map layer">{LAYERS.map((l) => <button key={l.key} className={layer === l.key ? "btn pri sm" : "btn sm"} aria-pressed={layer === l.key} onClick={() => setLayer(l.key)}>{l.label}</button>)}</div>
      <div className="mapwrap" style={{ padding: 6 }}>
        <svg viewBox={INDIA_BOX.join(" ")} role="group" aria-label="Map of India. Choose a state to open its map." style={{ display: "block", width: "100%", height: "auto", maxHeight: "74vh", margin: "0 auto" }}>
          {names.map((s) => { const v = val(s); const on = hover === s;
            return <path key={s} d={INDIA.states[s].o} fill={palette[shade(v, max)]} stroke={on ? "#c89739" : "#5d6f6b"} strokeWidth={on ? 2.2 : 0.7} vectorEffect="non-scaling-stroke" strokeLinejoin="round" style={{ cursor: "pointer", outline: "none" }}
              tabIndex={0} role="button" aria-label={`${s}: ${layer === "potential" ? inL(v) + " litres a day potential" : v + " " + L.label.toLowerCase()}. Open map.`} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s)} onBlur={() => setHover(null)}
              onClick={() => onOpen(s)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(s); } }}><title>{`${s} · ${layer === "potential" ? inL(v) + " L/day" : v} · click to open`}</title></path>; })}
          {hover && <path d={INDIA.states[hover].o} fill="none" stroke="#c89739" strokeWidth={2.4} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          {names.filter((s) => INDIA.states[s].n >= (layer === "potential" ? 5 : 7)).map((s) => { const v = val(s); const dark = shade(v, max) >= 3;
            return <text key={"t" + s} x={INDIA.states[s].x} y={INDIA.states[s].y} fontSize={9.5} textAnchor="middle" pointerEvents="none" fill={dark ? "#fff" : "#314452"} style={{ fontWeight: 600 }}>{s.length > 16 ? s.replace("Pradesh", "P.").replace("Jammu and Kashmir", "J&K") : s}{v > 0 ? <tspan x={INDIA.states[s].x} dy={11} fontWeight={800}>{show(v)}</tspan> : null}</text>; })}
        </svg></div>
      <div className="legend" style={{ marginTop: 8 }}><span className="mini">{L.note}.</span>
        <span className="mini" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>None{palette.map((c, i) => <i key={i} style={{ display: "inline-block", width: 16, height: 10, background: c, border: "1px solid #c9d3cb" }} />)}More</span>
        <span className="mini">Click a state to open its map.</span></div>
      {unknown.length > 0 && <p className="mini" style={{ color: "#b3372f" }}>These states are not on the map, so check the spelling on the partner record: {[...new Set(unknown)].join(", ")}.</p>}
    </div>
    <aside className="card pot" style={{ position: "sticky", top: 70 }}>
      {hover ? (<><h2>{hover}</h2>
        <PotBlock state={hover} row={sel} />
        {sel ? <table className="t"><tbody><tr><td>Active partners</td><td className="n"><b>{sel.active}</b></td></tr><tr><td>Distributors</td><td className="n">{sel.distributors}</td></tr><tr><td>Dealers</td><td className="n">{sel.dealers}</td></tr><tr><td>Open applications</td><td className="n">{sel.open_applications}</td></tr><tr><td>Orders, last 90 days</td><td className="n">{sel.orders_90d}</td></tr></tbody></table> : <p className="mini">No partners or applications here yet.</p>}
        <button className="btn pri" onClick={() => onOpen(hover)}>Open {hover} map</button></>)
        : (<><h2>India</h2>
          <div className="grid g2" style={{ margin: "8px 0" }}><Kpi label="Potential, litres a day" value={inL(INDIA_POT.lpd)} note={`${inL(INDIA_POT.month)} L a month (${POT.daysMonth} days)`} /><Kpi label="Needed to cover India" value={inL(INDIA_POT.dealers)} note={`dealers · ${INDIA_POT.distributors} distributors`} /></div>
          <div className="grid g2" style={{ margin: "8px 0" }}><Kpi label="Active partners" value={tot.active} note={`${tot.dst} distributors · ${tot.dlr} dealers`} /><Kpi label="Open applications" value={tot.apps} note="waiting for approval" /></div>
          <p className="mini" style={{ marginTop: 0 }}>Orders in the last 90 days: <b>{tot.orders}</b> ({inr(tot.sales)}).</p>
          <h3>{L.label}</h3>
          {ranked.length === 0 && <p className="mini">Nothing to show on this layer yet.</p>}
          {ranked.slice(0, 10).map(([s, v]) => <div className="check" key={s}><div style={{ flex: 1 }}><button className="lk" onClick={() => onOpen(s)}>{s}</button></div><b>{layer === "potential" ? inL(v) : v}</b></div>)}
          <p className="mini" style={{ marginTop: 8 }}>Point at a state for its numbers, click it to open the state map.</p></>)}
    </aside></div>
    <StateTable byState={byState} onOpen={onOpen} /></>);
}

const planOf = (s: string, r?: StateRow): { label: string; kind: "good" | "warn" | "info" } =>
  s === "Gujarat" ? { label: "Territories defined", kind: "good" } : r && (r.partners > 0 || r.open_applications > 0) ? { label: "Partner onboarding: plan territories", kind: "warn" } : { label: "Not started", kind: "info" };

/** Potential, partners and territory status for one state, shown beside the map. */
function PotBlock({ state, row }: { state: string; row?: StateRow }) {
  const p = STATE_POT[state]; const plan = planOf(state, row);
  return (<><div className="grid g2" style={{ margin: "6px 0" }}><Kpi label="Potential, litres a day" value={inL(p.lpd)} note={`${inL(p.month)} L a month`} /><Kpi label="Needed" value={inL(p.dealers)} note={`dealers · ${p.distributors} distributor${p.distributors === 1 ? "" : "s"}`} /></div>
    <p className="mini" style={{ margin: "0 0 6px" }}>{p.districts} district{p.districts === 1 ? "" : "s"} · <Badge kind={plan.kind}>{plan.label}</Badge></p></>);
}

/** Every state with its potential, what is needed, what is onboarded, and where territories stand. Click a row to open the state. */
function StateTable({ byState, onOpen }: { byState: Record<string, StateRow>; onOpen: (s: string) => void }) {
  const names = Object.keys(INDIA.states).sort((a, b) => STATE_POT[b].lpd - STATE_POT[a].lpd);
  const t = Object.values(byState).reduce((a, r) => ({ d: a.d + r.distributors, l: a.l + r.dealers, p: a.p + Math.max(0, r.partners - r.active) + r.open_applications }), { d: 0, l: 0, p: 0 });
  return (<div className="card" style={{ marginTop: 12 }}>
    <h2>State-wise potential in litres</h2>
    <p className="mini" style={{ marginTop: 0 }}>Territories are being defined state by state. Gujarat is done. When the first partner is onboarded in another state, open that state, check the districts with the most potential and use the AI advisor to plan its territories.</p>
    <div className="tw"><table className="t"><thead><tr><th>State</th><th className="n">Potential (L / day)</th><th className="n">Per month (L)</th><th className="n">Needed dealers / distributors</th><th className="n">Onboarded dealers / distributors</th><th className="n">Pending</th><th>Territories</th></tr></thead>
      <tbody>{names.map((s) => { const p = STATE_POT[s]; const r = byState[s]; const plan = planOf(s, r); return <tr key={s}>
        <td><button className="lk" onClick={() => onOpen(s)}>{s}</button></td><td className="n"><b>{inL(p.lpd)}</b></td><td className="n">{inL(p.month)}</td><td className="n">{inL(p.dealers)} / {p.distributors}</td>
        <td className="n">{r?.dealers ?? 0} / {r?.distributors ?? 0}</td><td className="n">{r ? Math.max(0, r.partners - r.active) + r.open_applications : 0}</td><td><Badge kind={plan.kind}>{plan.label}</Badge></td></tr>; })}
        <tr><td><b>India</b></td><td className="n"><b>{inL(INDIA_POT.lpd)}</b></td><td className="n"><b>{inL(INDIA_POT.month)}</b></td><td className="n"><b>{inL(INDIA_POT.dealers)} / {INDIA_POT.distributors}</b></td><td className="n"><b>{t.l} / {t.d}</b></td><td className="n"><b>{t.p}</b></td><td /></tr></tbody></table></div>
    <p className="mini">Potential = Census 2011 population grown 1.1% a year to 2026 × 80% who can buy × buy rate (10% rural, 30% urban, blended by each district&apos;s urban share) × 10 ml per buyer a day. Needed dealers = potential ÷ {POT.perDealer} litres a day per dealer, district by district; one distributor per district. {INDIA_POT.approx} of {INDIA_POT.districts} districts were formed after 2011, so their population is cut from the parent district. A planning estimate, not a forecast.</p></div>);
}

type P = { id: string; name: string; type_code: string; status: string; district: string; state?: string | null };
type A = { id: string; business_name: string; type_code: string; status: string; district: string; state?: string | null };
const TYPE: Record<string, string> = { DLR: "Dealer", DST: "Distributor", STK: "Circle Stockist", MST: "Master Stockist", SST: "Super Stockist", INS: "Institutional" };
const kind = (s: string) => (s === "Active" ? "good" : s === "Suspended" ? "crit" : s === "Agreement Pending" ? "warn" : "info") as "good" | "crit" | "warn" | "info";

/** One state, drawn district by district, with the partners and applicants in each district. */
export function StateView({ state, partners, apps, row, hier, onCreate }: { state: string; partners: P[]; apps: A[]; row?: StateRow; hier?: Tree; onCreate?: () => void }) {
  const g = INDIA.states[state]; const ds = DISTRICTS_BY_STATE[state] ?? [];
  const [pick, setPick] = useState<string | null>(null); const [by, setBy] = useState<"partners" | "potential" | "territories">("potential");
  const { counts, unmatched } = useMemo(() => districtCounts(state, partners, apps), [state, partners, apps]);
  const vb = useMemo(() => fitBox(g.b, 1.25, 0.05), [g]);
  const tiny = ds.every((x) => x.d.length < 120); const fs = vb[2] / 52, covered = ds.filter((d) => counts[d.n]?.active).length;
  const inD = (n: string) => ({ ps: partners.filter((p) => stateFor(p.state) === state && p.district.trim().toLowerCase() === n.toLowerCase() && p.status !== "Terminated"), as: apps.filter((a) => stateFor(a.state) === state && a.district.trim().toLowerCase() === n.toLowerCase() && a.status !== "Rejected") });
  const lpdOf = (n: string) => { const x = ds.find((q) => q.n === n); return x ? districtLpd(x) : 0; };
  const maxL = Math.max(0, ...ds.map(districtLpd)); const POTFILL = ["#f1eee0", "#d7ead9", "#a9d3b2", "#6fb383", "#2e7d4f"];
  const hasHier = !!hier && allClusters(hier).length > 0;
  const fill = (n: string) => { if (by === "territories" && hier) return colourOf(hier, n); if (by === "potential") return POTFILL[shade(lpdOf(n), maxL)]; const c = counts[n]; return c?.active ? "#b2dcdd" : c?.pending ? "#d9ecd2" : c?.applicants ? "#fbe6b8" : "#f1eee0"; };
  const d = pick ? inD(pick) : null;
  return (<><div className="grid g21" style={{ alignItems: "start" }}>
    <div>
      <div className="acts" style={{ marginBottom: 10 }} role="group" aria-label="Colour the map by"><span className="mini"><b>Colour by:</b></span><button className={by === "potential" ? "btn pri sm" : "btn sm"} aria-pressed={by === "potential"} onClick={() => setBy("potential")}>Potential (litres / day)</button><button className={by === "partners" ? "btn pri sm" : "btn sm"} aria-pressed={by === "partners"} onClick={() => setBy("partners")}>Partners</button>{hasHier && <button className={by === "territories" ? "btn pri sm" : "btn sm"} aria-pressed={by === "territories"} onClick={() => setBy("territories")}>Territories</button>}</div>
      <div className="mapwrap" style={{ padding: 6 }}>
        <svg viewBox={vb.join(" ")} role="group" aria-label={`Map of ${state} districts`} style={{ display: "block", width: "100%", height: "auto", maxHeight: "74vh", margin: "0 auto" }}>
          {ds.map((x, i) => { const on = pick === x.n; return <path key={i} d={x.d} fill={fill(x.n)} stroke={on ? "#c89739" : "#fff"} strokeWidth={on ? 2.6 : 1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" style={{ cursor: "pointer", outline: "none" }} tabIndex={0} role="button" aria-label={`${x.n} district`}
            onClick={() => setPick(on ? null : x.n)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(on ? null : x.n); } }}><title>{`${x.n} · ${inL(districtLpd(x))} L/day potential · ${counts[x.n]?.active ?? 0} active partner(s)`}</title></path>; })}
          {tiny && ds.map((x, i) => <circle key={"c" + i} cx={x.x} cy={x.y} r={vb[2] / 60} fill={fill(x.n)} stroke={pick === x.n ? "#c89739" : "#5d6f6b"} strokeWidth={1.4} vectorEffect="non-scaling-stroke" style={{ cursor: "pointer" }} onClick={() => setPick(pick === x.n ? null : x.n)}><title>{x.n}</title></circle>)}
          {pick && (() => { const x = ds.find((q) => q.n === pick); return x ? <path d={x.d} fill="none" stroke="#c89739" strokeWidth={2.6} vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null; })()}
          {ds.length <= 45 && ds.map((x, i) => <text key={"t" + i} x={x.x} y={x.y} fontSize={fs} textAnchor="middle" pointerEvents="none" fill="#314452" style={{ paintOrder: "stroke", stroke: "#fffcf2", strokeWidth: fs * 0.22, fontWeight: 600 }}>{x.n}</text>)}
        </svg></div>
      {by === "territories" ? <div className="legend" style={{ marginTop: 8 }}>{hier && allClusters(hier).map((k, i) => <span key={k.name}><i style={{ display: "inline-block", width: 14, height: 10, background: CLUSTER_COLOURS[i % CLUSTER_COLOURS.length], border: "1px solid #c9d3cb" }} /> {k.name}</span>)}</div> : by === "potential" ? <div className="legend" style={{ marginTop: 8 }}><span className="mini">Estimated litres a day by district.</span><span className="mini" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>Less{POTFILL.map((c, i) => <i key={i} style={{ display: "inline-block", width: 16, height: 10, background: c, border: "1px solid #c9d3cb" }} />)}More</span></div> :
      <div className="legend" style={{ marginTop: 8 }}>
        <span><i style={{ display: "inline-block", width: 14, height: 10, background: "#b2dcdd", border: "1px solid #c9d3cb" }} /> Has an active partner</span>
        <span><i style={{ display: "inline-block", width: 14, height: 10, background: "#d9ecd2", border: "1px solid #c9d3cb" }} /> Agreement pending</span>
        <span><i style={{ display: "inline-block", width: 14, height: 10, background: "#fbe6b8", border: "1px solid #c9d3cb" }} /> Applicants only</span>
        <span><i style={{ display: "inline-block", width: 14, height: 10, background: "#f1eee0", border: "1px solid #c9d3cb" }} /> No partner yet</span></div>}
      {unmatched > 0 && <p className="mini" style={{ color: "#b3372f" }}>{unmatched} partner or applicant record(s) in {state} have a district that is not on this map, so check the district spelling.</p>}
    </div>
    <aside className="card pot" style={{ position: "sticky", top: 70, maxHeight: "calc(100vh - 90px)", overflow: "auto" }}>
      {pick && d ? (<><h2>{pick}</h2><p className="mini" style={{ marginTop: 0 }}>{state}</p>
        <div className="grid g2" style={{ margin: "6px 0" }}><Kpi label="Potential, litres a day" value={inL(lpdOf(pick))} note={`${inL(lpdOf(pick) * POT.daysMonth)} L a month`} /><Kpi label="Dealers needed" value={dealersNeeded(lpdOf(pick))} note="plus 1 distributor" /></div>
        {d.ps.length === 0 && d.as.length === 0 && <div className="note">No partner or applicant in {pick} yet.</div>}
        {d.ps.length > 0 && <><h3>Partners ({d.ps.length})</h3>{d.ps.map((p) => <div className="check" key={p.id}><div style={{ flex: 1 }}><Link className="lk" href={`/partners/view/?id=${p.id}`}>{p.name}</Link><div className="mini">{TYPE[p.type_code] ?? p.type_code} · {p.id}</div></div><Badge kind={kind(p.status)}>{p.status}</Badge></div>)}</>}
        {d.as.length > 0 && <><h3 style={{ marginTop: 10 }}>Applicants ({d.as.length})</h3>{d.as.map((a) => <div className="check" key={a.id}><div style={{ flex: 1 }}><Link className="lk" href="/applications/">{a.business_name}</Link><div className="mini">{TYPE[a.type_code] ?? a.type_code}</div></div><Badge kind="info">{a.status}</Badge></div>)}</>}
        <p className="acts" style={{ marginTop: 10 }}>{onCreate && <Link className="btn pri sm" href={`/outreach/?s=${encodeURIComponent(state)}&d=${encodeURIComponent(pick)}`}>Find dealers in {pick}</Link>}<button className="btn sm" onClick={() => setPick(null)}>Back to {state}</button></p></>)
        : (<><h2>{state}</h2>
          <PotBlock state={state} row={row} />
          <div className="grid g2" style={{ margin: "8px 0" }}><Kpi label="Districts covered" value={`${covered} / ${ds.length}`} note="with an active partner" /><Kpi label="Active partners" value={row?.active ?? 0} note={`${row?.distributors ?? 0} distributors · ${row?.dealers ?? 0} dealers`} /></div>
          <table className="t"><tbody><tr><td>Open applications</td><td className="n">{row?.open_applications ?? 0}</td></tr><tr><td>EarthLabs orders, last 90 days</td><td className="n">{row?.orders_90d ?? 0}</td></tr></tbody></table>
          {row && row.distributors === 0 && (row.dealers > 0 || row.open_applications > 0) && <div className="note" style={{ marginTop: 8 }}>No active distributor in {state} yet.</div>}
          <h3 style={{ marginTop: 10 }}>Districts with partners</h3>
          {ds.filter((x) => counts[x.n]).sort((a, b) => (counts[b.n].active - counts[a.n].active) || a.n.localeCompare(b.n)).map((x) => { const c = counts[x.n]; return <div className="check" key={x.n}><div style={{ flex: 1 }}><button className="lk" onClick={() => setPick(x.n)}>{x.n}</button></div><span className="mini">{c.active} active{c.pending ? ` · ${c.pending} pending` : ""}{c.applicants ? ` · ${c.applicants} applicant${c.applicants === 1 ? "" : "s"}` : ""}</span></div>; })}
          {ds.every((x) => !counts[x.n]) && <p className="mini">No partner or applicant in {state} yet.</p>}
          <p className="mini" style={{ marginTop: 8 }}>Click a district to see who is in it.</p>{onCreate && <p style={{ margin: "6px 0 0" }}><Link className="btn out sm" href={`/outreach/?s=${encodeURIComponent(state)}`}>Dealer outreach for {state}</Link></p>}</>)}
    </aside></div>
    <div className="card" style={{ marginTop: 12 }}><div className="row"><h2 style={{ margin: 0 }}>Territories &amp; hierarchy · {state}</h2><div className="sp" />{onCreate && <button className="btn pri sm" onClick={onCreate}>{hasHier ? "Edit in the creator" : "Open the creator"}</button>}</div>
      {!hasHier ? <p className="mini">No territories are defined for {state} yet. Gujarat is done; other states are set up when the first partner is onboarded there. {onCreate ? "Open the creator to group the districts into clusters, circles and master circles, starting from a suggested layout." : "Super Admin or Sales can define them."}</p>
        : <div className="tw"><table className="t"><thead><tr><th>Level</th><th>Name</th><th>Districts</th><th className="n">Potential (L / day)</th><th className="n">Dealers needed</th></tr></thead><tbody>
          {hier!.masters.map((m) => [<tr key={"m" + m.name}><td><b>Master circle</b></td><td><b>{m.name}</b></td><td>{masterDistricts(m).length}</td><td className="n"><b>{inL(totalsFor(state, masterDistricts(m)).lpd)}</b></td><td className="n">{totalsFor(state, masterDistricts(m)).dealers}</td></tr>,
            ...m.circles.flatMap((c) => [<tr key={"c" + c.name}><td style={{ paddingLeft: 18 }}>Circle</td><td>{c.name}</td><td>{circleDistricts(c).length}</td><td className="n">{inL(totalsFor(state, circleDistricts(c)).lpd)}</td><td className="n">{totalsFor(state, circleDistricts(c)).dealers}</td></tr>,
              ...c.clusters.map((k) => <tr key={"k" + k.name}><td style={{ paddingLeft: 36 }}>Cluster</td><td>{k.name}<div className="mini">{k.districts.join(", ") || "no districts"}</div></td><td>{k.districts.length}</td><td className="n">{inL(totalsFor(state, k.districts).lpd)}</td><td className="n">{totalsFor(state, k.districts).dealers}</td></tr>)])])}
        </tbody></table></div>}</div>
    <div className="card" style={{ marginTop: 12 }}><h2>District-wise potential in litres · {state}</h2>
      <div className="tw"><table className="t"><thead><tr><th>District</th><th className="n">Potential (L / day)</th><th className="n">Per month (L)</th><th className="n">Dealers needed</th><th className="n">Active partners</th><th>Population (Census 2011)</th></tr></thead>
        <tbody>{[...ds].sort((a, b) => districtLpd(b) - districtLpd(a)).map((x) => { const l = districtLpd(x); return <tr key={x.n}><td><button className="lk" onClick={() => { setPick(x.n); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{x.n}</button>{x.f !== "c" ? " ≈" : ""}</td><td className="n"><b>{inL(l)}</b></td><td className="n">{inL(l * POT.daysMonth)}</td><td className="n">{dealersNeeded(l)}</td><td className="n">{counts[x.n]?.active ?? 0}</td><td>{inL(x.p)} · {Math.round(x.u * 100)}% urban</td></tr>; })}
          <tr><td><b>{state}</b></td><td className="n"><b>{inL(STATE_POT[state].lpd)}</b></td><td className="n"><b>{inL(STATE_POT[state].month)}</b></td><td className="n"><b>{inL(STATE_POT[state].dealers)}</b></td><td className="n"><b>{row?.active ?? 0}</b></td><td /></tr></tbody></table></div>
      <p className="mini">Census 2011 population grown 1.1% a year to 2026 × 80% who can buy × buy rate (10% rural, 30% urban) × 10 ml per buyer a day. ≈ marks districts formed after 2011, whose population is cut from the parent district. A planning estimate, not a forecast.</p></div></>);
}
