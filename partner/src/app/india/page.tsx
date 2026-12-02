"use client";
import { useEffect, useMemo, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg } from "@/components/ui";
import { TILES, LAYERS, layerValue, shade, tileFor, type Layer, type StateRow } from "@/lib/indiaMap";

const FILL = ["#eef1ee", "#cfe3d2", "#9ccaa5", "#5fa874", "#2e7d4f"];
function Inner() {
  const [rows, setRows] = useState<StateRow[]>([]); const [layer, setLayer] = useState<Layer>("partners"); const [pick, setPick] = useState<string>(""); const [err, setErr] = useState("");
  useEffect(() => { supabase.rpc("state_summary").then(({ data, error }) => { if (error) setErr(error.message); else setRows((data as StateRow[]) ?? []); }); }, []);
  const byTile = useMemo(() => { const m: Record<string, StateRow> = {}; for (const r of rows) { const t = tileFor(r.state); if (t) m[t] = m[t] ? { ...m[t], partners: m[t].partners + r.partners, active: m[t].active + r.active, distributors: m[t].distributors + r.distributors, dealers: m[t].dealers + r.dealers, open_applications: m[t].open_applications + r.open_applications, orders_90d: m[t].orders_90d + r.orders_90d, sales_90d: m[t].sales_90d + Number(r.sales_90d) } : { ...r, sales_90d: Number(r.sales_90d) }; } return m; }, [rows]);
  const unknown = rows.filter((r) => !tileFor(r.state));
  const max = Math.max(0, ...Object.values(byTile).map((r) => layerValue(r, layer)));
  const sel = pick ? byTile[pick] : undefined; const L = LAYERS.find((l) => l.key === layer)!;
  return (<><h1>India map</h1><p className="sub">One tile per state, shaded by the layer you choose. You see the states inside your own territory.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="card"><div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>{LAYERS.map((l) => <button key={l.key} className={layer === l.key ? "btn pri" : "btn"} onClick={() => setLayer(l.key)}>{l.label}</button>)}</div>
      <p className="mini">{L.note}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(10, minmax(54px, 1fr))", gap: 4, maxWidth: 760 }}>
        {Object.entries(TILES).map(([name, [c, r]]) => { const v = layerValue(byTile[name], layer); return (
          <button key={name} title={`${name}: ${v}`} onClick={() => setPick(name)} aria-label={`${name}: ${v}`} style={{ gridColumn: c + 1, gridRow: r + 1, aspectRatio: "1", border: pick === name ? "2px solid #14532d" : "1px solid #c9d3cb", borderRadius: 6, background: layer === "gaps" && v > 0 ? "#f3b8a8" : FILL[shade(v, max)], fontSize: 10, lineHeight: 1.1, padding: 2, cursor: "pointer", color: "#14301f" }}>
            <div>{name.length > 11 ? name.split(" ").map((w) => w[0]).join("") : name}</div><b>{v || ""}</b></button>); })}
      </div>
      <p className="mini" style={{ marginTop: 8 }}>Darker means more. {layer === "gaps" ? "Red tiles have partners or applications but no active distributor." : ""}</p></div>
    {pick && <div className="card"><h2>{pick}</h2>{sel ? <table><tbody>
      <tr><td>Active partners</td><td>{sel.active}</td></tr><tr><td>Distributors</td><td>{sel.distributors}</td></tr><tr><td>Dealers</td><td>{sel.dealers}</td></tr>
      <tr><td>Open applications</td><td>{sel.open_applications}</td></tr><tr><td>EarthLabs orders, last 90 days</td><td>{sel.orders_90d}</td></tr></tbody></table> : <p>No partners or applications here yet.</p>}</div>}
    {unknown.length > 0 && <Msg>Some partners have a state that is not on the map: {unknown.map((u) => u.state).join(", ")}. Correct the spelling on the partner record.</Msg>}</>);
}
export default function Page() { return <Shell page="india">{(p) => (["super_admin", "sales", "accounts", "warehouse"].includes(p.role) ? <Inner /> : <Msg>This screen is for EarthLabs staff.</Msg>)}</Shell>; }
