"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg, when } from "@/components/ui";

type M = { dispatched_at: string; challan: string; distributor_id: string; distributor: string; dealer_id: string; dealer: string; sku: string; product: string | null; batch_ref: string; units: number; delivered: boolean };
type T = { order_id: string; placed_at: string; dealer_id: string; dealer: string; distributor_id: string; distributor: string; status: string; units_ordered: number; units_dispatched: number; challans: number; received: boolean; received_at: string | null };
type S = { distributor_id: string; sku: string; batch_ref: string; on_hand: number };

/** EarthLabs view: which material (product and batch) went to which dealer, and what each distributor holds. No prices, payments or credit. */
function Inner() {
  const [rows, setRows] = useState<M[]>([]); const [stock, setStock] = useState<S[]>([]); const [q, setQ] = useState(""); const [err, setErr] = useState(""); const [trk, setTrk] = useState<T[]>([]);
  useEffect(() => {
    const t = setTimeout(async () => { const { data, error } = await supabase.rpc("material_trace", { q }); if (error) setErr(error.message); else { setErr(""); setRows((data as M[]) ?? []); } }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => { const t = setTimeout(async () => { const { data } = await supabase.rpc("order_tracking", { q }); setTrk((data as T[]) ?? []); }, 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { supabase.from("distributor_stock").select("distributor_id,sku,batch_ref,on_hand").gt("on_hand", 0).order("distributor_id").limit(500).then(({ data }) => setStock((data as S[]) ?? [])); }, []);
  return (<><h1>Material to dealers</h1><p className="sub">Distributors sell to dealers from their own stock. EarthLabs sees which batch of which product went to which dealer, and what each distributor holds, not the dealer price or payment.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="card"><label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="batch, dealer, distributor or product" /></label>
      <table><thead><tr><th>Date</th><th>Challan</th><th>Distributor</th><th>Dealer</th><th>Product</th><th>Batch</th><th>Units</th><th>Delivered</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={r.challan + r.sku + r.batch_ref + i}><td>{when(r.dispatched_at)}</td><td>{r.challan}</td><td>{r.distributor}<div className="mini">{r.distributor_id}</div></td><td>{r.dealer}<div className="mini">{r.dealer_id}</div></td><td>{r.product ?? r.sku}</td><td>{r.batch_ref}</td><td>{r.units}</td><td>{r.delivered ? "Yes" : "In transit"}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={8}>No dispatches to dealers yet.</td></tr>}</tbody></table></div>
    <h2>Dealer orders placed with distributors</h2><p className="sub">EarthLabs sees the order and whether the dealer has received it. Billing between a distributor and its dealer stays between them.</p>
    <div className="card"><table><thead><tr><th>Order</th><th>Placed</th><th>Dealer</th><th>Distributor</th><th>Status</th><th>Units</th><th>Challans</th><th>Received</th></tr></thead><tbody>
      {trk.map((o) => <tr key={o.order_id}><td>{o.order_id}</td><td>{when(o.placed_at)}</td><td>{o.dealer}<div className="mini">{o.dealer_id}</div></td><td>{o.distributor}<div className="mini">{o.distributor_id}</div></td><td>{o.status}</td><td>{o.units_dispatched} of {o.units_ordered} sent</td><td>{o.challans}</td><td>{o.received ? "Yes" + (o.received_at ? ", " + when(o.received_at) : "") : "Not yet"}</td></tr>)}
      {trk.length === 0 && <tr><td colSpan={8}>No dealer orders yet.</td></tr>}</tbody></table></div>
    <h2>Stock held by distributors</h2><div className="card"><table><thead><tr><th>Distributor</th><th>Product</th><th>Batch</th><th>On hand (units)</th></tr></thead><tbody>
      {stock.map((s) => <tr key={s.distributor_id + s.sku + s.batch_ref}><td>{s.distributor_id}</td><td>{s.sku}</td><td>{s.batch_ref}</td><td>{s.on_hand}</td></tr>)}
      {stock.length === 0 && <tr><td colSpan={4}>No distributor stock recorded yet.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="dealer-material">{(p) => (["super_admin", "sales", "accounts", "warehouse"].includes(p.role) ? <Inner /> : <Msg>This screen is for EarthLabs staff.</Msg>)}</Shell>; }
