"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Msg, when } from "@/components/ui";
import { inr, type Quote } from "@/lib/orders";
import { sourceLabel, pendingUnits } from "@/lib/hybrid";
import Link from "next/link";
import { notify, askForm } from "@/lib/dialog";

type Item = { sku: string; name: string; pack_size: number; moq: number; mrp: number; price: number };
type DO = { id: string; status: string; total: number; order_source: string; created_at: string; note: string | null };
type L = { order_id: string; sku: string; units: number; unit_price: number; amount: number; dispatched_units: number };
type D = { source_challan_no: string | null; file_path: string | null; doc_no: string | null; id: string; order_id: string; vehicle: string | null; lr_no: string | null; dispatched_at: string; delivered_at: string | null };
type SR = { week_start: string; sku: string; sold_units: number; on_hand_units: number; submitted_at: string };
type Ev = { at: string; status: string; note: string | null };
type Inv = { file_path: string | null; doc_no: string | null; id: string; order_id: string; due_on: string; total: number; paid: number; status: string; dealer_marked_on: string | null };

/** A dealer who has a distributor orders from that distributor; the distributor fulfils from its own stock. */
export default function DealerOrders() {
  const [items, setItems] = useState<Item[]>([]); const [cart, setCart] = useState<Record<string, number>>({}); const [q, setQ] = useState<Quote | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [dist, setDist] = useState<string | null>(null);
  const [orders, setOrders] = useState<DO[]>([]); const [open, setOpen] = useState<string | null>(null);
  const [lines, setLines] = useState<L[]>([]); const [dsp, setDsp] = useState<D[]>([]); const [ev, setEv] = useState<Ev[]>([]); const [invs, setInvs] = useState<Inv[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [sr, setSr] = useState<SR[]>([]);
  const load = useCallback(async () => {
    setOrders(((await supabase.from("dealer_orders").select("id,status,total,order_source,created_at,note").order("created_at", { ascending: false }).limit(50)).data as DO[]) ?? []);
    setInvs(((await supabase.from("dealer_invoices").select("id,order_id,due_on,total,paid,status,doc_no,file_path,dealer_marked_on").order("issued_on", { ascending: false }).limit(50)).data as Inv[]) ?? []);
    setSr(((await supabase.from("dealer_stock_reports").select("week_start,sku,sold_units,on_hand_units,submitted_at").order("week_start", { ascending: false }).limit(200)).data as SR[]) ?? []);
  }, []);
  useEffect(() => { supabase.rpc("my_price_list").then(({ data }) => setItems((data as Item[]) ?? [])); load();
    supabase.auth.getUser().then(async ({ data }) => { if (!data.user) return; const { data: p } = await supabase.from("profiles").select("partner_id").eq("id", data.user.id).single(); const pid = (p as { partner_id: string | null } | null)?.partner_id; if (pid) { const { data: r } = await supabase.rpc("relationship_at", { pid }); setDist((r as string | null) ?? null); } }); }, [load]);
  const picked = Object.entries(cart).filter(([, c]) => c > 0).map(([sku, cartons]) => ({ sku, cartons }));
  useEffect(() => {
    if (!picked.length) { setQ(null); setErr(""); return; }
    const t = setTimeout(async () => { const { data, error } = await supabase.rpc("quote_order", { items: picked }); if (error) { setErr(error.message); setQ(null); } else { setErr(""); setQ(data as Quote); } }, 300);
    return () => clearTimeout(t);
  }, [JSON.stringify(picked)]); // eslint-disable-line react-hooks/exhaustive-deps
  async function place() { setBusy(true); const { data, error } = await supabase.rpc("place_dealer_order", { items: picked }); setBusy(false); if (error) { setErr(error.message); return; } setCart({}); setQ(null); setErr(""); await notify("Order placed", `Order ${data} sent to your distributor ${dist ?? ""}. They will accept it and deliver from their stock.`); load(); }
  async function show(id: string) {
    if (open === id) { setOpen(null); return; } setOpen(id);
    setLines(((await supabase.from("dealer_order_lines").select("order_id,sku,units,unit_price,amount,dispatched_units").eq("order_id", id)).data as L[]) ?? []);
    setDsp(((await supabase.from("dealer_dispatches").select("id,order_id,vehicle,lr_no,dispatched_at,delivered_at,doc_no,source_challan_no,file_path").eq("order_id", id).order("dispatched_at")).data as D[]) ?? []);
    setEv(((await supabase.from("dealer_order_events").select("at,status,note").eq("order_id", id).order("at")).data as Ev[]) ?? []);
  }
  async function act(fn: string, args: Record<string, unknown>, ok: string) { const { error } = await supabase.rpc(fn, args); setMsg({ ok: !error, t: error ? error.message : ok }); load(); if (open) setOpen(null); }
  async function paid(i: Inv) { const f = await askForm(`I have paid ${i.id}`, [{ name: "mode", label: "Payment mode", type: "select", options: ["Bank transfer", "UPI", "Cheque", "Cash"] }, { name: "utr", label: "Reference / UTR (optional)" }], { ok: "Mark as paid", intro: "Your distributor is told and confirms once the money reaches them." }); if (!f) return; act("dealer_mark_paid", { inv_id: i.id, utr_: f.utr || null, mode_: f.mode || null }, "Marked as paid. Your distributor will confirm"); }
  async function stockUpdate() {
    const wk = new Date(); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7)); const wks = wk.toISOString().slice(0, 10);
    const last = (sku: string) => sr.find((r) => r.sku === sku && r.week_start === wks) ?? sr.find((r) => r.sku === sku);
    const f = await askForm("Weekly stock update", items.flatMap((i) => [{ name: "s_" + i.sku, label: `${i.name}: units sold this week`, value: String(sr.find((r) => r.sku === i.sku && r.week_start === wks)?.sold_units ?? "") }, { name: "h_" + i.sku, label: `${i.name}: units in stock now${last(i.sku) ? ` (last reported ${last(i.sku)!.on_hand_units})` : ""}`, value: String(sr.find((r) => r.sku === i.sku && r.week_start === wks)?.on_hand_units ?? "") }]), { ok: "Send update", intro: "Once a week, tell your distributor (and EarthLabs, quantities only) how much you sold and how much stock you still hold. Sending again in the same week corrects it." });
    if (!f) return;
    const rows = items.filter((i) => f["s_" + i.sku] !== "" || f["h_" + i.sku] !== "").map((i) => ({ sku: i.sku, sold: Number(f["s_" + i.sku] || 0), on_hand: Number(f["h_" + i.sku] || 0) }));
    if (!rows.length) { setMsg({ ok: false, t: "Enter at least one product" }); return; }
    const { error } = await supabase.rpc("submit_dealer_stock_report", { items: rows }); setMsg({ ok: !error, t: error ? error.message : "Weekly stock update sent" }); load();
  }
  async function openDoc(path: string | null) { if (!path) return; const { data } = await supabase.storage.from("dealer-docs").createSignedUrl(path, 120); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener"); }
  return (<><h1>My orders</h1><p className="sub">{dist ? `You order from your distributor (${dist}). The distributor accepts your order, delivers from its own stock and invoices you.` : "No distributor is assigned to you yet. EarthLabs will link you to one."}</p>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    {dist && <><h2>Order from my distributor</h2><div className="card"><table><thead><tr><th>Product</th><th>Your price / unit (ex GST)</th><th>Units / carton</th><th>Min cartons</th><th>Cartons</th></tr></thead><tbody>
      {items.map((i) => (<tr key={i.sku}><td>{i.name}<div style={{ fontSize: 12 }}>MRP {inr(i.mrp)}</div></td><td>{inr(i.price)}</td><td>{i.pack_size}</td><td>{i.moq}</td><td><input aria-label={`Cartons of ${i.name}`} style={{ width: 80, margin: 0 }} inputMode="numeric" value={cart[i.sku] ?? ""} onChange={(e) => setCart({ ...cart, [i.sku]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></td></tr>))}
      {items.length === 0 && <tr><td colSpan={5}>No products are available for you yet.</td></tr>}</tbody></table>
      {err && <div style={{ marginTop: 10 }}><Msg kind="bad">{err}</Msg></div>}
      {q && <div style={{ marginTop: 14 }}><table><tbody><tr><td>Goods value</td><td style={{ textAlign: "right" }}>{inr(q.taxable)}</td></tr>{q.applied.map((a) => <tr key={a.id}><td>Scheme: {a.name}</td><td style={{ textAlign: "right" }}>− {inr(a.amt)}</td></tr>)}<tr><td>GST 18%</td><td style={{ textAlign: "right" }}>{inr(q.gst)}</td></tr><tr><td><b>Total</b></td><td style={{ textAlign: "right" }}><b>{inr(q.total)}</b></td></tr></tbody></table>
        <button className="btn" disabled={busy} onClick={place}>{busy ? "Placing…" : "Send order to my distributor"}</button></div>}</div></>}
    {dist && <><h2>Weekly stock update <button className="btn sm" onClick={stockUpdate}>Update this week</button></h2><p className="sub">Update once a week: what you sold and what you still hold. {sr.length ? `Last update ${when(sr[0].submitted_at)}.` : "You have not sent one yet."}</p>
      <div className="card"><table><thead><tr><th>Week of</th><th>Product</th><th>Units sold</th><th>Units in stock</th></tr></thead><tbody>
        {[...new Set(sr.map((r) => r.week_start))].slice(0, 6).flatMap((w) => sr.filter((r) => r.week_start === w).map((r) => ({ ...r, nm: items.find((i) => i.sku === r.sku)?.name ?? r.sku })).sort((x, y) => x.nm.localeCompare(y.nm)).map((r, i) => <tr key={w + r.sku}><td>{i === 0 ? when(w) : ""}</td><td>{r.nm}<div className="mini">{r.sku}</div></td><td>{r.sold_units}</td><td>{r.on_hand_units}</td></tr>))}
        {sr.length === 0 && <tr><td colSpan={4}>No stock updates yet.</td></tr>}</tbody></table></div></>}
    <h2>My invoices and payments</h2><p className="sub">Invoices from your distributor. Pay as agreed with your distributor and mark it here; they confirm receipt.</p><div className="card"><table><thead><tr><th>Invoice</th><th>Order</th><th>Total</th><th>Paid</th><th>Pending</th><th>Status</th><th></th></tr></thead><tbody>
      {invs.map((i) => <tr key={i.id}><td>{i.doc_no || i.id}{i.file_path && <div className="mini"><Link href={`/doc/?k=dinvoice&id=${encodeURIComponent(i.id)}`} target="_blank" rel="noopener">View / print</Link>{i.file_path && <> · <a href="#" onClick={(e) => { e.preventDefault(); openDoc(i.file_path); }}>Distributor's copy</a></>}</div>}</td><td>{i.order_id}</td><td>{inr(i.total)}</td><td>{inr(i.paid)}</td><td><b>{inr(i.total - i.paid)}</b></td><td>{i.status}{i.dealer_marked_on && i.status !== "Paid" && <div className="mini">You marked it paid; awaiting confirmation</div>}</td><td>{i.status !== "Paid" && !i.dealer_marked_on && <button className="btn sm" onClick={() => paid(i)}>I have paid</button>}</td></tr>)}
      {invs.length === 0 && <tr><td colSpan={7}>No invoices yet.</td></tr>}</tbody></table><p className="mini">Total pending: <b>{inr(invs.reduce((n, i) => n + (i.status === "Cancelled" ? 0 : i.total - i.paid), 0))}</b></p></div>
    <h2>Order history</h2><div className="card"><table><thead><tr><th>Order</th><th>Placed</th><th>Total incl. GST</th><th>Status</th></tr></thead><tbody>
      {orders.map((o) => { const inv = invs.find((i) => i.order_id === o.id); return (<><tr key={o.id}><td><a href="#" onClick={(e) => { e.preventDefault(); show(o.id); }}>{o.id}</a><div className="mini">{sourceLabel(o.order_source)} · <Link href={`/doc/?k=dpo&id=${encodeURIComponent(o.id)}`} target="_blank" rel="noopener">Purchase order</Link></div></td><td>{when(o.created_at)}</td><td>{inr(o.total)}{inv && <div className="mini">Invoice {inv.doc_no || inv.id} · {inv.status}{inv.id && <> · <Link href={`/doc/?k=dinvoice&id=${encodeURIComponent(inv.id)}`} target="_blank" rel="noopener">View invoice</Link></>}{inv.file_path && <> · <a href="#" onClick={(e) => { e.preventDefault(); openDoc(inv.file_path); }}>Distributor's copy</a></>}</div>}</td><td>{o.status}{o.status === "Submitted" && <> <button className="btn sm" onClick={() => act("dealer_order_action", { oid: o.id, act: "cancel", why: "Cancelled by dealer" }, "Order cancelled")}>Cancel</button></>}</td></tr>
        {open === o.id && <tr key={o.id + "d"}><td colSpan={4}><table><tbody>{lines.map((l) => <tr key={l.sku}><td>{l.sku}</td><td>{l.units} units</td><td>{inr(l.unit_price)} / unit</td><td>{inr(l.amount)}</td><td>Dispatched {l.dispatched_units} · pending {pendingUnits(l.units, l.dispatched_units)}</td></tr>)}</tbody></table>
          {dsp.map((d) => <p key={d.id}>Challan {d.doc_no || d.id}{d.source_challan_no ? ` · EarthLabs challan ${d.source_challan_no}` : ""}{d.vehicle ? ` · ${d.vehicle}` : ""}{d.lr_no ? ` · LR ${d.lr_no}` : ""}<> · <Link href={`/doc/?k=dchallan&id=${encodeURIComponent(d.id)}`} target="_blank" rel="noopener">View challan</Link></>{d.file_path && <> · <a href="#" onClick={(e) => { e.preventDefault(); openDoc(d.file_path); }}>Distributor's copy</a></>} · {when(d.dispatched_at)} · {d.delivered_at ? `delivered ${when(d.delivered_at)}` : <button className="btn sm" onClick={() => act("confirm_dealer_delivery", { did: d.id }, "Delivery confirmed")}>I received this</button>}</p>)}
          <ul>{ev.map((e, i) => <li key={i}>{when(e.at)} · {e.status}{e.note ? ` · ${e.note}` : ""}</li>)}</ul></td></tr>}</>); })}
      {orders.length === 0 && <tr><td colSpan={4}>No orders yet.</td></tr>}</tbody></table></div></>);
}
