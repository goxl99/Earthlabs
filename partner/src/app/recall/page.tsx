"use client";
import { useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg, when } from "@/components/ui";
import { saveCsv } from "@/lib/download";
import { askReason, askConfirm, notify } from "@/lib/dialog";

type R = { level: string; ref: string; at: string | null; from_id: string; from_name: string; to_id: string; to_name: string; sku: string; product: string | null; units: number; delivered: boolean };
/** Batch recall: type a batch number and see every place it went, from EarthLabs to partner, partner to dealer, and what is still on a shelf. */
function Inner({ role }: { role: string }) {
  const [b, setB] = useState(""); const [rows, setRows] = useState<R[] | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function search() { setBusy(true); setErr(""); const { data, error } = await supabase.rpc("batch_recall", { b }); setBusy(false); if (error) { setErr(error.message); setRows(null); } else setRows((data as R[]) ?? []); }
  async function tell() {
    const msg = await askReason("Notice for batch " + b.trim(), "Notice (for example: stop selling this batch and hold stock)", "Send"); if (!msg) return;
    if (!(await askConfirm("Send notice", "Send this notice to every partner shown below?"))) return;
    const { data, error } = await supabase.rpc("batch_recall_notify", { b, msg }); if (error) setErr(error.message); else notify("Notice sent", `${data} partners were notified.`);
  }
  const units = (lv: string) => (rows ?? []).filter((r) => r.level === lv).reduce((s, r) => s + r.units, 0);
  return (<><h1>Batch recall search</h1><p className="sub">Enter a batch number. You see where it went from EarthLabs, from each distributor to its dealers, and what is still with distributors.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="card"><div className="row"><label style={{ flex: 1 }}>Batch number<input value={b} onChange={(e) => setB(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="e.g. EL-20261201-001" /></label>
      <button className="btn pri" onClick={search} disabled={busy || b.trim().length < 3}>Trace batch</button></div></div>
    {rows && <div className="card">
      <p><b>{units("EarthLabs to partner")}</b> units sent by EarthLabs · <b>{units("Distributor to dealer")}</b> units sent to dealers · <b>{units("Still with distributor")}</b> units still with distributors</p>
      <div className="row"><button className="btn" onClick={() => saveCsv(`batch-${b.trim()}.csv`, rows.map((r) => ({ Step: r.level, Reference: r.ref, Date: r.at ?? "", From: r.from_name, To: r.to_name, To_ID: r.to_id, SKU: r.sku, Product: r.product ?? "", Units: r.units, Delivered: r.delivered ? "Yes" : "No" })))}>Download CSV</button>
        {role === "super_admin" && rows.length > 0 && <button className="btn" onClick={tell}>Send notice to these partners</button>}</div>
      <table><thead><tr><th>Step</th><th>Reference</th><th>Date</th><th>From</th><th>To</th><th>Product</th><th>Units</th><th>Delivered</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td>{r.level}</td><td>{r.ref}</td><td>{r.at ? when(r.at) : ""}</td><td>{r.from_name}</td><td>{r.to_name}<div className="mini">{r.to_id}</div></td><td>{r.product ?? r.sku}</td><td>{r.units}</td><td>{r.delivered ? "Yes" : "No"}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={8}>This batch was not found in any dispatch or distributor stock.</td></tr>}</tbody></table></div>}</>);
}
export default function Page() { return <Shell page="recall">{(p) => (["super_admin", "sales", "accounts", "warehouse"].includes(p.role) ? <Inner role={p.role} /> : <Msg>This screen is for EarthLabs staff.</Msg>)}</Shell>; }
