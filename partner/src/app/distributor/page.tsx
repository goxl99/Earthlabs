"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Kpi, Msg, when } from "@/components/ui";
import { inr } from "@/lib/orders";
import { referralLink, sourceLabel, creditDecision, dealerActions, pendingUnits, isLowStock, suggestReorder, parseItems } from "@/lib/hybrid";
import { askForm, askConfirm, notify } from "@/lib/dialog";

type Dash = { dealers: number; active_dealers: number; orders_total: number; orders_direct: number; orders_generated: number; pending_fulfilment: number; billed: number; collected: number; outstanding: number; overdue: number; credit_exposure: number; low_stock: number };
type Dealer = { id: string; name: string; district: string; status: string; orders_90d: number; billed_90d: number };
type Pos = { enabled: boolean; blocked: boolean; approval: string | null; limit: number; days: number; outstanding: number; overdue: number; available: number; utilisation_pct: number };
type Ord = { id: string; dealer_id: string; status: string; total: number; order_source: string; created_at: string };
type OL = { order_id: string; sku: string; units: number; dispatched_units: number };
type St = { sku: string; batch_ref: string; on_hand: number };
type Lv = { sku: string; reorder_level: number };
type Inv = { id: string; dealer_id: string; order_id: string; issued_on: string; due_on: string; total: number; paid: number; status: string };

function Inner({ me }: { me: string }) {
  const [d, setD] = useState<Dash | null>(null); const [dealers, setDealers] = useState<Dealer[]>([]); const [pos, setPos] = useState<Record<string, Pos>>({});
  const [ords, setOrds] = useState<Ord[]>([]); const [ols, setOls] = useState<OL[]>([]); const [stock, setStock] = useState<St[]>([]); const [lv, setLv] = useState<Lv[]>([]); const [invs, setInvs] = useState<Inv[]>([]); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    setD(((await supabase.rpc("distributor_dashboard")).data as Dash) ?? null);
    const ds = ((await supabase.rpc("my_network")).data as Dealer[]) ?? []; setDealers(ds);
    const p: Record<string, Pos> = {};
    await Promise.all(ds.map(async (x) => { const r = await supabase.rpc("dealer_credit_position", { dealer: x.id }); if (r.data) p[x.id] = r.data as Pos; }));
    setPos(p);
    setOrds(((await supabase.from("dealer_orders").select("id,dealer_id,status,total,order_source,created_at").order("created_at", { ascending: false }).limit(50)).data as Ord[]) ?? []);
    setOls(((await supabase.from("dealer_order_lines").select("order_id,sku,units,dispatched_units").limit(500)).data as OL[]) ?? []);
    setStock(((await supabase.from("distributor_stock").select("sku,batch_ref,on_hand").eq("distributor_id", me).order("sku")).data as St[]) ?? []);
    setLv(((await supabase.from("distributor_stock_levels").select("sku,reorder_level").eq("distributor_id", me)).data as Lv[]) ?? []);
    setInvs(((await supabase.from("dealer_invoices").select("id,dealer_id,order_id,issued_on,due_on,total,paid,status").order("issued_on", { ascending: false }).limit(100)).data as Inv[]) ?? []);
  }, [me]);
  useEffect(() => { load(); }, [load]);
  const done = (error: { message: string } | null, ok = "Saved") => { setMsg({ ok: !error, t: error ? error.message : ok }); load(); };

  async function addDealer() {
    const f = await askForm("Add new dealer", [
      { name: "biz", label: "Business name", required: true }, { name: "contact", label: "Contact person" },
      { name: "ph", label: "Mobile number", required: true }, { name: "mail", label: "E-mail" },
      { name: "dist", label: "District" }, { name: "gst", label: "GSTIN (if any)" },
    ], { ok: "Generate referral link", intro: "The dealer completes registration through your link. EarthLabs verifies the documents and approves the dealer before the account is activated and linked to you." });
    if (!f) return;
    const { data, error } = await supabase.rpc("refer_dealer", { biz: f.biz, contact: f.contact, ph: f.ph, mail: f.mail, st: "Gujarat", dist: f.dist, gst: f.gst });
    if (error) { setMsg({ ok: false, t: error.message }); return; }
    const link = referralLink((data as { referral_code: string }).referral_code);
    navigator.clipboard?.writeText(link).catch(() => {});
    await notify("Referral link ready", `Share this link with ${f.biz}: ${link} (copied). Your Partner ID ${me} is the referral code.`); load();
  }
  async function credit(x: Dealer) {
    const c = pos[x.id];
    const f = await askForm(`Credit terms: ${x.name}`, [
      { name: "en", label: "Credit", type: "select", options: ["Enabled", "Disabled"], value: c?.enabled ? "Enabled" : "Disabled" },
      { name: "lim", label: "Credit limit (₹)", type: "number", required: true, min: 0, value: c?.limit ?? 0 },
      { name: "days", label: "Credit period (days)", type: "number", required: true, min: 0, value: c?.days ?? 0 },
      { name: "open", label: "Opening balance (₹, first time only)", type: "number", min: 0, value: 0 },
      { name: "dep", label: "Security deposit (₹)", type: "number", min: 0, value: 0 },
      { name: "terms", label: "Special terms" },
    ], { ok: "Save terms", intro: "Terms must stay inside EarthLabs credit policy. Limits above the approval threshold wait for Super Admin." });
    if (!f) return;
    const dec = creditDecision(Number(f.lim), Number(f.days)); if (!dec.ok) { setMsg({ ok: false, t: dec.reason ?? "Outside policy" }); return; }
    const { data, error } = await supabase.rpc("set_dealer_credit", { dealer: x.id, en: f.en === "Enabled", lim: Number(f.lim), days: Number(f.days), opening: Number(f.open || 0), deposit: Number(f.dep || 0), terms: f.terms || null });
    done(error, data === "Pending" ? "Saved. Waiting for EarthLabs approval because it is above the approval threshold." : "Credit terms saved");
  }
  async function block(x: Dealer, b: boolean) { if (b && !(await askConfirm("Block credit?", `${x.name} will not be invoiced on credit until restored.`, "Block credit", true))) return; const { error } = await supabase.rpc("set_dealer_credit_block", { dealer: x.id, blocked_: b }); done(error, b ? "Credit blocked" : "Credit restored"); }
  async function pay(x: Dealer) {
    const f = await askForm(`Record payment: ${x.name}`, [
      { name: "amt", label: "Amount received (₹)", type: "number", required: true, min: 1 },
      { name: "mode", label: "Payment mode", type: "select", options: ["Bank transfer", "UPI", "Cheque", "Cash"] },
      { name: "utr", label: "Transaction reference" }, { name: "note", label: "Note" },
    ], { ok: "Record payment", intro: "Allocated to the oldest unpaid invoices first. Anything extra is kept as an advance." });
    if (!f) return;
    const { error } = await supabase.rpc("record_dealer_payment", { dealer: x.id, amt: Number(f.amt), mode_: f.mode, utr_: f.utr || null, inv_id: null, note: f.note || null }); done(error, "Payment recorded");
  }
  async function ask(x: Dealer) {
    const f = await askForm(`Request to EarthLabs: ${x.name}`, [{ name: "k", label: "Request", type: "select", options: ["Dealer reassignment", "Territory change", "Credit exception", "Special commercial approval"] }, { name: "note", label: "Reason", required: true }], { ok: "Send request", intro: "Only EarthLabs can reassign a dealer or change territories. Your request goes to Super Admin." });
    if (!f) return;
    const kind = ({ "Dealer reassignment": "dealer_reassign", "Territory change": "territory_change", "Credit exception": "credit_exception", "Special commercial approval": "special_commercial" } as Record<string, string>)[f.k];
    const { error } = await supabase.rpc("request_partner_change", { kind_: kind, pid: x.id, note: f.note }); done(error, "Request sent to EarthLabs");
  }
  async function invoice(o: Ord) { const { data, error } = await supabase.rpc("issue_dealer_invoice", { oid: o.id }); done(error, `Invoice ${data} issued`); }
  async function act(o: Ord, a: string) {
    let why: string | undefined;
    if (["reject", "cancel", "hold"].includes(a)) { const f = await askForm(`${a[0].toUpperCase() + a.slice(1)} order ${o.id}`, [{ name: "why", label: "Reason", required: true }], { ok: "Confirm" }); if (!f) return; why = f.why; }
    const { error } = await supabase.rpc("dealer_order_action", { oid: o.id, act: a, why }); done(error, "Order updated");
  }
  async function dispatch(o: Ord) {
    const mine = ols.filter((l) => l.order_id === o.id && pendingUnits(l.units, l.dispatched_units) > 0);
    if (!mine.length) { setMsg({ ok: false, t: "Nothing is pending on this order" }); return; }
    const f = await askForm(`Dispatch order ${o.id}`, [
      ...mine.flatMap((l) => [{ name: "u_" + l.sku, label: `${l.sku}: units to send (pending ${pendingUnits(l.units, l.dispatched_units)})` }, { name: "b_" + l.sku, label: `${l.sku}: batch (stock: ${stock.filter((x) => x.sku === l.sku).map((x) => `${x.batch_ref} ${x.on_hand}`).join(", ") || "none"})` }]),
      { name: "vehicle", label: "Vehicle no." }, { name: "transporter", label: "Transporter" }, { name: "driver", label: "Driver" }, { name: "lr", label: "LR / docket no." },
    ], { ok: "Create challan", intro: "Leave units empty for products you are not sending now. Pending units stay on the order for a later challan." });
    if (!f) return;
    const lines = mine.filter((l) => Number(f["u_" + l.sku]) > 0).map((l) => ({ sku: l.sku, units: Math.floor(Number(f["u_" + l.sku])), batch_ref: f["b_" + l.sku] || "UNBATCHED" }));
    const { data, error } = await supabase.rpc("dispatch_dealer_order", { oid: o.id, lines, vehicle_: f.vehicle, transporter_: f.transporter, driver_: f.driver, lr: f.lr }); done(error, `Challan ${data} created`);
  }
  async function adjust(opening: boolean) {
    const f = await askForm(opening ? "Add opening stock" : "Adjust stock", [{ name: "sku", label: "Product SKU", required: true }, { name: "batch", label: "Batch no." }, { name: "qty", label: opening ? "Units" : "Units (+ add, − remove)", required: true }, { name: "why", label: "Reason", required: true }], { ok: "Save" });
    if (!f) return; const { error } = await supabase.rpc("adjust_distributor_stock", { s: f.sku.trim(), batch: f.batch, delta_: Math.trunc(Number(f.qty)), why: f.why, opening }); done(error, "Stock updated");
  }
  async function level(sku: string) {
    const f = await askForm(`Reorder level for ${sku}`, [{ name: "lvl", label: "Alert when total units fall to", required: true }], { ok: "Save" });
    if (!f) return; const { error } = await supabase.rpc("set_reorder_level", { s: sku, lvl: Math.trunc(Number(f.lvl)) }); done(error, "Reorder level saved");
  }
  async function reorder(sku: string, qty: number) {
    const f = await askForm(`Purchase order to EarthLabs: ${sku}`, [{ name: "items", label: "Items (SKU=cartons, comma separated)", required: true, value: `${sku}=${Math.max(1, qty)}` }], { ok: "Place purchase order", intro: "This goes to EarthLabs as your own order: approval, payment and dispatch follow the normal EarthLabs flow. On delivery the goods are added to your stock automatically." });
    if (!f) return; const items = parseItems(f.items); if (!items.length) { setMsg({ ok: false, t: "Enter at least one item like SKU=2" }); return; }
    const { data, error } = await supabase.rpc("place_order", { items }); done(error, `Purchase order ${data} sent to EarthLabs`);
  }
  async function forDealer() {
    const f = await askForm("Order for a dealer", [{ name: "dealer", label: "Dealer Partner ID", required: true }, { name: "items", label: "Items (SKU=cartons, comma separated)", required: true }], { ok: "Create order" });
    if (!f) return; const items = parseItems(f.items); if (!items.length) { setMsg({ ok: false, t: "Enter at least one item like SKU=2" }); return; }
    const { data, error } = await supabase.rpc("place_dealer_order_for", { dealer: f.dealer.trim(), items }); done(error, `Order ${data} created for the dealer`);
  }
  const totals = stock.reduce<Record<string, number>>((m, x) => { m[x.sku] = (m[x.sku] ?? 0) + x.on_hand; return m; }, {});
  const skus = Array.from(new Set([...Object.keys(totals), ...lv.map((x) => x.sku)])).sort();
  const invoiced = new Set(invs.map((i) => i.order_id));

  if (!d) return <p>Loading…</p>;
  return (<><h1>Distributor business</h1><p className="sub">Run your dealer network inside EarthLabs policy. Dealer prices, invoices and payments stay between you and your dealers; EarthLabs sees which material went to which dealer.</p>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    <div className="kpis"><Kpi label="Dealers" value={d.dealers} note={`${d.active_dealers} active`} /><Kpi label="Orders" value={d.orders_total} note={`${d.orders_direct} direct · ${d.orders_generated} by you`} /><Kpi label="Pending fulfilment" value={d.pending_fulfilment} /><Kpi label="Low stock items" value={d.low_stock} /><Kpi label="Billed to dealers" value={inr(d.billed)} note={`Collected ${inr(d.collected)}`} /><Kpi label="Outstanding" value={inr(d.outstanding)} note={`Overdue ${inr(d.overdue)}`} /><Kpi label="Credit exposure" value={inr(d.credit_exposure)} /></div>
    <h2>Dealers <button className="btn sm" onClick={addDealer}>Add new dealer</button></h2>
    <div className="card"><table><thead><tr><th>Dealer</th><th>Status</th><th>Orders (90 d)</th><th>Credit limit</th><th>Outstanding</th><th>Available</th><th></th></tr></thead><tbody>
      {dealers.map((x) => { const c = pos[x.id]; return <tr key={x.id}><td><b>{x.name}</b><div className="mini">{x.id} · {x.district}</div></td><td>{x.status}</td><td>{x.orders_90d}</td>
        <td>{c?.enabled ? inr(c.limit) + ` / ${c.days} d` : "No credit"}{c?.approval === "Pending" && <div className="mini">Awaiting EarthLabs approval</div>}{c?.blocked && <div className="mini">Blocked</div>}</td><td>{inr(c?.outstanding ?? 0)}{c && c.overdue > 0 && <div className="mini">Overdue {inr(c.overdue)}</div>}</td><td>{c?.enabled ? inr(c.available) : "—"}</td>
        <td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => credit(x)}>Credit</button> <button className="btn sm" onClick={() => pay(x)}>Record payment</button> <button className="btn sm" onClick={() => block(x, !c?.blocked)}>{c?.blocked ? "Restore" : "Block"}</button> <button className="btn sm" onClick={() => ask(x)}>Ask EarthLabs</button></td></tr>; })}
      {dealers.length === 0 && <tr><td colSpan={7}>No dealers are linked to you yet. Refer a dealer; EarthLabs verifies, approves and links them.</td></tr>}</tbody></table></div>
    <h2>Dealer orders <button className="btn sm" onClick={forDealer}>Order for a dealer</button></h2><p className="sub">Dealers order from you. You accept, dispatch from your own stock (full or partial challans) and invoice the dealer. EarthLabs only sees which material went to which dealer.</p><div className="card"><table><thead><tr><th>Order</th><th>Dealer</th><th>Origin</th><th>Status</th><th>Value</th><th>Pending units</th><th></th></tr></thead><tbody>
      {ords.map((o) => { const pu = ols.filter((l) => l.order_id === o.id).reduce((n, l) => n + pendingUnits(l.units, l.dispatched_units), 0); return <tr key={o.id}><td>{o.id}<div className="mini">{when(o.created_at)}</div></td><td>{o.dealer_id}</td><td>{sourceLabel(o.order_source)}</td><td>{o.status}</td><td>{inr(o.total)}</td><td>{pu}</td>
        <td style={{ whiteSpace: "nowrap" }}>{dealerActions(o.status).map((a) => <button key={a} className="btn sm" onClick={() => (a === "dispatch" ? dispatch(o) : act(o, a))}>{a[0].toUpperCase() + a.slice(1)}</button>)}{!invoiced.has(o.id) && !["Submitted", "Rejected", "Cancelled"].includes(o.status) && <button className="btn sm" onClick={() => invoice(o)}>Invoice dealer</button>}{invoiced.has(o.id) && <span className="mini"> Invoiced</span>}</td></tr>; })}
      {ords.length === 0 && <tr><td colSpan={7}>No dealer orders yet.</td></tr>}</tbody></table></div>
    <h2>My stock <button className="btn sm" onClick={() => adjust(true)}>Opening stock</button> <button className="btn sm" onClick={() => adjust(false)}>Adjust</button></h2><p className="sub">Batch-wise stock you hold. It grows when EarthLabs delivers your purchase orders and falls when you dispatch to dealers. When it runs low, buy from EarthLabs.</p><div className="card"><table><thead><tr><th>Product</th><th>On hand</th><th>Batches</th><th>Reorder level</th><th></th></tr></thead><tbody>
      {skus.map((k) => { const r = lv.find((x) => x.sku === k)?.reorder_level ?? 0; const t = totals[k] ?? 0; const low = isLowStock(t, r); return <tr key={k}><td>{k}</td><td>{t}{low && <b style={{ color: "#b3261e" }}> Low</b>}</td><td>{stock.filter((x) => x.sku === k).map((x) => `${x.batch_ref}: ${x.on_hand}`).join(", ") || "—"}</td><td>{r || "Not set"}</td><td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => level(k)}>Set level</button> <button className="btn sm" onClick={() => reorder(k, Math.ceil(suggestReorder(t, r)))}>Order from EarthLabs</button></td></tr>; })}
      {skus.length === 0 && <tr><td colSpan={5}>No stock recorded. Add opening stock, or order from EarthLabs.</td></tr>}</tbody></table></div>
    <h2>Dealer invoices and collections</h2><div className="card"><table><thead><tr><th>Invoice</th><th>Dealer</th><th>Issued</th><th>Due</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>
      {invs.map((i) => <tr key={i.id}><td>{i.id}</td><td>{i.dealer_id}</td><td>{when(i.issued_on)}</td><td>{when(i.due_on)}</td><td>{inr(i.total)}</td><td>{inr(i.paid)}</td><td>{i.status}</td></tr>)}
      {invs.length === 0 && <tr><td colSpan={7}>No dealer invoices yet.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="distributor">{(p) => (p.role === "distributor" && p.partner_id ? <Inner me={p.partner_id} /> : <Msg>This screen is for distributors.</Msg>)}</Shell>; }
