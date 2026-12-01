"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Kpi, Msg, when } from "@/components/ui";
import { inr } from "@/lib/orders";
import { referralLink, sourceLabel, creditDecision } from "@/lib/hybrid";
import { askForm, askConfirm, notify } from "@/lib/dialog";

type Dash = { dealers: number; active_dealers: number; orders_total: number; orders_direct: number; orders_generated: number; pending_fulfilment: number; billed: number; collected: number; outstanding: number; overdue: number; credit_exposure: number };
type Dealer = { id: string; name: string; district: string; status: string; orders_90d: number; billed_90d: number };
type Pos = { enabled: boolean; blocked: boolean; approval: string | null; limit: number; days: number; outstanding: number; overdue: number; available: number; utilisation_pct: number };
type Ord = { id: string; partner_id: string; status: string; total: number; order_source: string; created_at: string };
type Inv = { id: string; dealer_id: string; order_id: string; issued_on: string; due_on: string; total: number; paid: number; status: string };

function Inner({ me }: { me: string }) {
  const [d, setD] = useState<Dash | null>(null); const [dealers, setDealers] = useState<Dealer[]>([]); const [pos, setPos] = useState<Record<string, Pos>>({});
  const [ords, setOrds] = useState<Ord[]>([]); const [invs, setInvs] = useState<Inv[]>([]); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    setD(((await supabase.rpc("distributor_dashboard")).data as Dash) ?? null);
    const ds = ((await supabase.rpc("my_network")).data as Dealer[]) ?? []; setDealers(ds);
    const p: Record<string, Pos> = {};
    await Promise.all(ds.map(async (x) => { const r = await supabase.rpc("dealer_credit_position", { dealer: x.id }); if (r.data) p[x.id] = r.data as Pos; }));
    setPos(p);
    setOrds(((await supabase.from("orders").select("id,partner_id,status,total,order_source,created_at").neq("partner_id", me).order("created_at", { ascending: false }).limit(50)).data as Ord[]) ?? []);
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
  const invoiced = new Set(invs.map((i) => i.order_id));

  if (!d) return <p>Loading…</p>;
  return (<><h1>Distributor business</h1><p className="sub">Run your dealer network inside EarthLabs policy. Everything you do here is visible to EarthLabs; dealers and stock stay in one central record.</p>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    <div className="kpis"><Kpi label="Dealers" value={d.dealers} note={`${d.active_dealers} active`} /><Kpi label="Orders" value={d.orders_total} note={`${d.orders_direct} direct · ${d.orders_generated} by you`} /><Kpi label="Pending fulfilment" value={d.pending_fulfilment} /><Kpi label="Billed to dealers" value={inr(d.billed)} note={`Collected ${inr(d.collected)}`} /><Kpi label="Outstanding" value={inr(d.outstanding)} note={`Overdue ${inr(d.overdue)}`} /><Kpi label="Credit exposure" value={inr(d.credit_exposure)} /></div>
    <h2>Dealers <button className="btn sm" onClick={addDealer}>Add new dealer</button></h2>
    <div className="card"><table><thead><tr><th>Dealer</th><th>Status</th><th>Orders (90 d)</th><th>Credit limit</th><th>Outstanding</th><th>Available</th><th></th></tr></thead><tbody>
      {dealers.map((x) => { const c = pos[x.id]; return <tr key={x.id}><td><b>{x.name}</b><div className="mini">{x.id} · {x.district}</div></td><td>{x.status}</td><td>{x.orders_90d}</td>
        <td>{c?.enabled ? inr(c.limit) + ` / ${c.days} d` : "No credit"}{c?.approval === "Pending" && <div className="mini">Awaiting EarthLabs approval</div>}{c?.blocked && <div className="mini">Blocked</div>}</td><td>{inr(c?.outstanding ?? 0)}{c && c.overdue > 0 && <div className="mini">Overdue {inr(c.overdue)}</div>}</td><td>{c?.enabled ? inr(c.available) : "—"}</td>
        <td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => credit(x)}>Credit</button> <button className="btn sm" onClick={() => pay(x)}>Record payment</button> <button className="btn sm" onClick={() => block(x, !c?.blocked)}>{c?.blocked ? "Restore" : "Block"}</button> <button className="btn sm" onClick={() => ask(x)}>Ask EarthLabs</button></td></tr>; })}
      {dealers.length === 0 && <tr><td colSpan={7}>No dealers are linked to you yet. Refer a dealer; EarthLabs verifies, approves and links them.</td></tr>}</tbody></table></div>
    <h2>Dealer orders</h2><div className="card"><table><thead><tr><th>Order</th><th>Dealer</th><th>Origin</th><th>Status</th><th>Value</th><th></th></tr></thead><tbody>
      {ords.map((o) => <tr key={o.id}><td>{o.id}<div className="mini">{when(o.created_at)}</div></td><td>{o.partner_id}</td><td>{sourceLabel(o.order_source)}</td><td>{o.status}</td><td>{inr(o.total)}</td>
        <td>{!invoiced.has(o.id) && !["Pending Approval", "Cancelled"].includes(o.status) && <button className="btn sm" onClick={() => invoice(o)}>Invoice dealer</button>}{invoiced.has(o.id) && <span className="mini">Invoiced</span>}</td></tr>)}
      {ords.length === 0 && <tr><td colSpan={6}>No dealer orders yet.</td></tr>}</tbody></table></div>
    <h2>Dealer invoices and collections</h2><div className="card"><table><thead><tr><th>Invoice</th><th>Dealer</th><th>Issued</th><th>Due</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>
      {invs.map((i) => <tr key={i.id}><td>{i.id}</td><td>{i.dealer_id}</td><td>{when(i.issued_on)}</td><td>{when(i.due_on)}</td><td>{inr(i.total)}</td><td>{inr(i.paid)}</td><td>{i.status}</td></tr>)}
      {invs.length === 0 && <tr><td colSpan={7}>No dealer invoices yet.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="distributor">{(p) => (p.role === "distributor" && p.partner_id ? <Inner me={p.partner_id} /> : <Msg>This screen is for distributors.</Msg>)}</Shell>; }
