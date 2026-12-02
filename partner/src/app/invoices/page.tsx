"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg, when } from "@/components/ui";
import { inr } from "@/lib/orders";
import { balanceText, canReviewProof } from "@/lib/money";
import type { Role } from "@/lib/roles";
import { askForm, askConfirm, askReason, notify } from "@/lib/dialog";

type Inv = { id: string; order_id: string; partner_id: string; issued_on: string; supply_state: string; taxable: number; cgst: number; sgst: number; igst: number; total: number };
type Cn = { id: string; invoice_id: string; partner_id: string; amount: number; reason: string; issued_on: string };
type Led = { id: number; at: string; kind: string; ref: string; debit: number; credit: number; narration: string | null; partner_id: string };
type Proof = { id: number; partner_id: string; order_id: string; utr: string; amount: number; file_path: string | null; note: string | null; mode?: string | null; bank?: string | null; paid_on?: string | null; status: string; reason: string | null; submitted_at: string };
type Bal = { id: string; paid: number; credited: number; balance: number };
type Line = { sku: string; name: string; units: number; unit_price: number; amount: number };

function Inner({ role }: { role: Role }) {
  const money = role === "super_admin" || role === "accounts";
  const [inv, setInv] = useState<Inv[]>([]); const [cn, setCn] = useState<Cn[]>([]); const [led, setLed] = useState<Led[]>([]); const [proofs, setProofs] = useState<Proof[]>([]);
  const [open, setOpen] = useState<string | null>(null); const [lines, setLines] = useState<Line[]>([]); const [toInvoice, setToInvoice] = useState<{ id: string; partner_id: string; total: number }[]>([]);
  const [bals, setBals] = useState<Record<string, Bal>>({}); const [tab, setTab] = useState("invoices"); const [pid, setPid] = useState(""); const [bal, setBal] = useState<number | null>(null); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    setInv(((await supabase.from("invoices").select("*").order("issued_on", { ascending: false }).limit(50)).data as Inv[]) ?? []);
    { const { data } = await supabase.rpc("invoice_balances"); setBals(Object.fromEntries(((data as Bal[]) ?? []).map((b) => [b.id, b]))); }
    setCn(((await supabase.from("credit_notes").select("id,invoice_id,partner_id,amount,reason,issued_on").order("issued_on", { ascending: false }).limit(50)).data as Cn[]) ?? []);
    let l = supabase.from("ledger_entries").select("id,at,kind,ref,debit,credit,narration,partner_id").order("id", { ascending: false }).limit(50); if (pid) l = l.eq("partner_id", pid);
    setLed(((await l).data as Led[]) ?? []);
    if (money) {
      setProofs(((await supabase.from("payment_proofs").select("*").eq("status", "Submitted").order("submitted_at").limit(50)).data as Proof[]) ?? []);
      const { data: os } = await supabase.from("orders").select("id,partner_id,total").in("status", ["Payment Confirmed", "Dispatched", "Delivered"]).order("created_at", { ascending: false }).limit(100);
      const { data: done } = await supabase.from("invoices").select("order_id").limit(500);
      const have = new Set((done ?? []).map((d: { order_id: string }) => d.order_id));
      setToInvoice(((os ?? []) as { id: string; partner_id: string; total: number }[]).filter((o) => !have.has(o.id)));
    }
    if (pid && money) { const { data } = await supabase.rpc("ledger_balance", { pid }); setBal(data as number); } else setBal(null);
  }, [pid, money]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const h = window.location.hash.replace("#", ""); if (["payments", "ledgers", "credit", "invoices"].includes(h)) setTab(h); }, []);
  async function call(fn: string, args: Record<string, unknown>) { const { error } = await supabase.rpc(fn, args); setMsg({ ok: !error, t: error ? error.message : "Done" }); load(); }
  async function show(id: string) { if (open === id) { setOpen(null); return; } setOpen(id); setLines(((await supabase.from("invoice_lines").select("sku,name,units,unit_price,amount").eq("invoice_id", id)).data as Line[]) ?? []); }
  async function addPayment(i: Inv) {
    const b = bals[i.id]; const today = new Date().toISOString().slice(0, 10);
    const f = await askForm(`Add payment details · ${i.id}`, [
      { name: "amt", label: "Amount received (₹)", type: "number", required: true, min: 1, max: b?.balance, value: String(b?.balance ?? ""), hint: `Balance due ${inr(b?.balance ?? 0)}` },
      { name: "how", label: "How was it paid?", type: "select", required: true, options: ["Bank transfer (NEFT / RTGS / IMPS)", "UPI", "Cheque / demand draft", "Gateway"], value: "Bank transfer (NEFT / RTGS / IMPS)" },
      { name: "utr", label: "UTR / reference number", required: true, hint: "At least 6 characters. Each UTR can be recorded once." },
      { name: "paid", label: "Payment date", type: "date", required: true, value: today },
      { name: "bank", label: "Bank (optional)" }, { name: "note", label: "Note (optional)" }], { ok: "Record payment" });
    if (!f) return;
    const { data, error } = await supabase.rpc("record_invoice_payment", { iid: i.id, utr: f.utr.trim(), amt: Number(f.amt), how: f.how, paid: f.paid || null, pay_bank: f.bank?.trim() || null, note: f.note?.trim() || null });
    setMsg({ ok: !error, t: error ? error.message : String(data) }); load();
  }
  async function proofFile(p: Proof) { if (!p.file_path) return; const { data } = await supabase.storage.from("payment-proofs").createSignedUrl(p.file_path, 300); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener"); }
  return (<><h1>{money ? "Invoices, payments & ledger" : "My invoices & ledger"}</h1><p className="sub">GST invoices, payment verification and partner ledgers. Entries are never edited; corrections use credit and debit notes.</p><div className="tabs" role="tablist">{(money ? [["invoices", "Invoices"], ["payments", "Payments"], ["ledgers", "Partner ledgers"], ["credit", "Credit & reminders"]] : [["invoices", "My invoices"], ["ledgers", "My ledger"]]).map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className="tabbtn" onClick={() => setTab(k)}>{n}</button>)}</div>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    {tab === "payments" && money && <>
      <h2>Payment proofs to check ({proofs.length})</h2>
      <div className="card"><table><thead><tr><th>Partner</th><th>Order</th><th>UTR</th><th>Amount</th><th>Note</th><th></th></tr></thead><tbody>
        {proofs.map((p) => (<tr key={p.id}><td>{p.partner_id}</td><td>{p.order_id}</td><td>{p.utr}</td><td>{inr(p.amount)}</td><td>{[p.mode, p.bank, p.paid_on ? `paid ${p.paid_on}` : "", p.note].filter(Boolean).join(" · ")}{p.file_path && <> · <a href="#" onClick={(e) => { e.preventDefault(); proofFile(p); }}>advice</a></>}</td>
          <td style={{ whiteSpace: "nowrap" }}><button className="btn sm" style={{ marginRight: 6 }} disabled={!canReviewProof(role)} onClick={async () => (await askConfirm("Review payment", `Confirm ${inr(p.amount)} with UTR ${p.utr}? Check the bank statement first.`, "Confirm received")) && call("confirm_payment_proof", { proof_id: p.id })}>Confirm received</button>
            <button className="btn sm red" onClick={async () => { const why = await askReason("Reject payment proof", "Reason (the partner sees this)", "Reject", true); if (why) call("reject_payment_proof", { proof_id: p.id, why }); }}>Reject</button></td></tr>))}
        {proofs.length === 0 && <tr><td colSpan={6}>No payment proofs waiting.</td></tr>}</tbody></table></div>
      <h2>Paid orders awaiting dispatch ({toInvoice.length})</h2><p className="mini">The final invoice is issued automatically with the challan when Warehouse dispatches. Use the button only for an order that was dispatched without one.</p>
      <div className="card"><table><tbody>{toInvoice.map((o) => <tr key={o.id}><td>{o.id}</td><td>{o.partner_id}</td><td>{inr(o.total)}</td><td><span className="mini">Proforma: <Link href={`/doc/?k=proforma&id=${encodeURIComponent(o.id)}`} target="_blank" rel="noopener">view</Link></span> <button className="btn sm" onClick={() => call("issue_invoice", { oid: o.id })}>Issue invoice now</button></td></tr>)}
        {toInvoice.length === 0 && <tr><td>No paid order is waiting for an invoice.</td></tr>}</tbody></table></div>
      <BatchSync />
      <h2>Record a payment received</h2>
      <div className="card"><p style={{ margin: 0 }}>For money received outside an order (for example an advance). A UTR can be recorded once only.</p>
        <button className="btn" style={{ marginTop: 8 }} onClick={async () => { const f = await askForm("Record a payment received", [{ name: "pid", label: "Partner ID", required: true, hint: "For example ELP-DLR-0001" }, { name: "utr", label: "UTR / reference number", required: true }, { name: "amt", label: "Amount received (₹)", type: "number", required: true, min: 1 }, { name: "note", label: "Note (optional)" }], { ok: "Record payment" }); if (!f) return; call("record_payment", { pid: f.pid.trim(), utr: f.utr.trim(), amt: Number(f.amt), mode: "Bank transfer", note: f.note.trim() }); }}>Record payment</button></div>
    </>}
    {role === "dealer" && <DealerLeg show={tab === "ledgers" ? "ledger" : "invoices"} />}
    {tab === "invoices" && <><h2>{role === "dealer" ? "Invoices from EarthLabs" : "Invoices"}</h2>
    <div className="card"><table><thead><tr><th>Invoice</th>{money && <th>Partner</th>}<th>Date</th><th className="n">Taxable</th><th className="n">GST</th><th className="n">Total</th><th className="n">Paid</th><th className="n">Balance</th><th>Actions</th></tr></thead><tbody>
      {inv.map((i) => (<><tr key={i.id}><td><a href="#" onClick={(e) => { e.preventDefault(); show(i.id); }}>{i.id}</a><div className="mini">{i.order_id}</div></td>{money && <td>{i.partner_id}</td>}<td style={{ whiteSpace: "nowrap" }}>{when(i.issued_on)}</td><td className="n">{inr(i.taxable)}</td><td className="n">{inr(Number(i.cgst) + Number(i.sgst) + Number(i.igst))}<div className="mini">{Number(i.igst) > 0 ? `IGST ${inr(i.igst)}` : `CGST ${inr(i.cgst)} · SGST ${inr(i.sgst)}`}</div></td><td className="n">{inr(i.total)}</td><td className="n">{inr((bals[i.id]?.paid ?? 0) + (bals[i.id]?.credited ?? 0))}</td><td className="n"><b>{bals[i.id] ? inr(bals[i.id].balance) : ""}</b></td>
        <td><div className="acts"><Link className="btn sm" href={`/doc/?k=invoice&id=${encodeURIComponent(i.id)}`} target="_blank" rel="noopener">View / print</Link>{money && (bals[i.id]?.balance ?? 0) > 0.005 && <button className="btn sm" onClick={() => addPayment(i)}>Add payment</button>}{money && <button className="btn sm" onClick={async () => { const f = await askForm(`Credit note against ${i.id}`, [{ name: "a", label: "Amount incl. GST (₹)", type: "number", required: true, min: 1, max: Number(i.total), hint: `Maximum ${inr(i.total)}` }, { name: "why", label: "Reason", type: "textarea", required: true }], { ok: "Issue credit note" }); if (f) call("issue_credit_note", { inv_id: i.id, amt: Number(f.a), why: f.why.trim() }); }}>Credit note</button>}</div></td></tr>
        {open === i.id && <tr key={i.id + "d"}><td colSpan={9}><table><tbody>{lines.map((l) => <tr key={l.sku}><td>{l.name}</td><td>{l.units} units</td><td>{inr(l.unit_price)} / unit</td><td>{inr(l.amount)}</td></tr>)}</tbody></table>
          <p style={{ margin: "8px 0 0" }}>Place of supply: {i.supply_state}</p></td></tr>}</>))}
      {inv.length === 0 && <tr><td colSpan={9}>No invoices yet.</td></tr>}</tbody></table></div>
    <h2>Credit notes</h2>
    <div className="card"><table><tbody>{cn.map((c) => <tr key={c.id}><td>{c.id}</td>{money && <td>{c.partner_id}</td>}<td>against {c.invoice_id}</td><td>{when(c.issued_on)}</td><td>{inr(c.amount)}</td><td>{c.reason}</td></tr>)}{cn.length === 0 && <tr><td>No credit notes.</td></tr>}</tbody></table></div>
    </>}
    {tab === "ledgers" && <><h2>{role === "dealer" ? "Ledger with EarthLabs" : "Ledger"}</h2>
    {money && <p><input aria-label="Filter ledger by Partner ID" placeholder="Partner ID, e.g. ELP-DLR-0001" value={pid} onChange={(e) => setPid(e.target.value.trim())} style={{ maxWidth: 280 }} />{bal !== null && <b style={{ marginLeft: 12 }}>{balanceText(bal)}</b>}</p>}
    <div className="card"><table><thead><tr><th>Date</th>{money && <th>Partner</th>}<th>Entry</th><th>Reference</th><th>Debit</th><th>Credit</th><th>Narration</th></tr></thead><tbody>
      {led.map((e) => <tr key={e.id}><td>{when(e.at)}</td>{money && <td>{e.partner_id}</td>}<td>{e.kind.replace("_", " ")}</td><td>{e.ref}</td><td>{e.debit > 0 ? inr(e.debit) : ""}</td><td>{e.credit > 0 ? inr(e.credit) : ""}</td><td>{e.narration}</td></tr>)}
      {led.length === 0 && <tr><td colSpan={7}>No entries yet.</td></tr>}</tbody></table>
      <p style={{ fontSize: 12 }}>Debit = the partner owes EarthLabs (invoice). Credit = money received or credit note. Entries are never edited; mistakes are corrected by a credit note.</p></div></>}
    {tab === "credit" && money && <CreditReminders />}</>);
}
type DInv = { id: string; order_id: string; issued_on: string; due_on: string; total: number; paid: number; status: string; doc_no: string | null; file_path: string | null; dealer_marked_on: string | null };
type DLed = { id: number; at: string; kind: string; ref: string; debit: number; credit: number; narration: string | null };
/** A dealer linked to a distributor: invoices the distributor issues, what is pending, and the ledger between the two of them. EarthLabs does not see this. */
function DealerLeg({ show }: { show: "invoices" | "ledger" }) {
  const [invs, setInvs] = useState<DInv[]>([]); const [led, setLed] = useState<DLed[]>([]); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    setInvs(((await supabase.from("dealer_invoices").select("id,order_id,issued_on,due_on,total,paid,status,doc_no,file_path,dealer_marked_on").order("issued_on", { ascending: false }).limit(100)).data as DInv[]) ?? []);
    setLed(((await supabase.from("dealer_ledger").select("id,at,kind,ref,debit,credit,narration").order("id", { ascending: false }).limit(100)).data as DLed[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (invs.length === 0 && led.length === 0) return null;
  const pending = invs.reduce((n, i) => n + (i.status === "Cancelled" ? 0 : Number(i.total) - Number(i.paid)), 0);
  async function paid(i: DInv) {
    const f = await askForm(`I have paid ${i.id}`, [{ name: "mode", label: "Payment mode", type: "select", options: ["Bank transfer", "UPI", "Cheque", "Cash"] }, { name: "utr", label: "Reference / UTR (optional)" }], { ok: "Mark as paid", intro: "Your distributor is told and confirms once the money reaches them." });
    if (!f) return; const { error } = await supabase.rpc("dealer_mark_paid", { inv_id: i.id, utr_: f.utr || null, mode_: f.mode || null }); setMsg({ ok: !error, t: error ? error.message : "Marked as paid. Your distributor will confirm" }); load();
  }
  async function openFile(path: string | null) { if (!path) return; const { data } = await supabase.storage.from("dealer-docs").createSignedUrl(path, 120); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener"); }
  return (<>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    {show === "invoices" && <><h2>Invoices from my distributor</h2><p className="sub">Invoices your distributor issues against your orders. Pay as agreed with your distributor, then mark it paid here; they confirm receipt. To pay now: <b>{inr(pending)}</b></p>
      <div className="card"><table><thead><tr><th>Invoice</th><th>Date</th><th className="n">Total</th><th className="n">Paid</th><th className="n">Pending</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {invs.map((i) => <tr key={i.id}><td>{i.doc_no || i.id}<div className="mini">Order {i.order_id}</div></td><td style={{ whiteSpace: "nowrap" }}>{when(i.issued_on)}<div className="mini">Due {when(i.due_on)}</div></td><td className="n">{inr(i.total)}</td><td className="n">{inr(i.paid)}</td><td className="n"><b>{inr(Number(i.total) - Number(i.paid))}</b></td><td>{i.status}{i.dealer_marked_on && i.status !== "Paid" && <div className="mini">You marked it paid; awaiting confirmation</div>}</td>
          <td><div className="acts"><Link className="btn sm" href={`/doc/?k=dinvoice&id=${encodeURIComponent(i.id)}`} target="_blank" rel="noopener">View / print</Link>{i.file_path && <button className="btn sm" onClick={() => openFile(i.file_path)}>Distributor&apos;s copy</button>}{i.status !== "Paid" && i.status !== "Cancelled" && !i.dealer_marked_on && <button className="btn sm" onClick={() => paid(i)}>I have paid</button>}</div></td></tr>)}
        {invs.length === 0 && <tr><td colSpan={7}>No invoices from your distributor yet.</td></tr>}</tbody></table></div></>}
    {show === "ledger" && <><h2>Ledger with my distributor</h2><p className="sub">Debit is what you owe your distributor (invoices); credit is what you have paid. You owe: <b>{inr(Math.max(led.reduce((n, e) => n + Number(e.debit) - Number(e.credit), 0), 0))}</b></p>
      <div className="card"><table><thead><tr><th>Date</th><th>Entry</th><th>Reference</th><th className="n">Debit</th><th className="n">Credit</th><th>Narration</th></tr></thead><tbody>
        {led.map((e) => <tr key={e.id}><td>{when(e.at)}</td><td>{e.kind.replace("_", " ")}</td><td>{e.ref}</td><td className="n">{Number(e.debit) > 0 ? inr(e.debit) : ""}</td><td className="n">{Number(e.credit) > 0 ? inr(e.credit) : ""}</td><td>{e.narration}</td></tr>)}
        {led.length === 0 && <tr><td colSpan={6}>No entries yet.</td></tr>}</tbody></table></div></>}</>);
}
type Sync = { linked: boolean; queued: number; sent: number; failed: number; last_sent: string | null; errors: { id: number; kind: string; ref: string; error: string }[] };
/** Orders, invoices and payments flow to the Batch Management accounting. This shows whether the link is healthy. */
function BatchSync() {
  const [st, setSt] = useState<Sync | null>(null); const [m, setM] = useState("");
  const load = useCallback(async () => { const { data, error } = await supabase.rpc("batch_sync_status"); if (error) setM(error.message); else setSt(data as Sync); }, []);
  useEffect(() => { load(); }, [load]);
  return (<><h2>Batch Management sync</h2><div className="card">{m && <Msg kind="bad">{m}</Msg>}
    {st && <><p style={{ margin: 0 }}>{st.linked ? "Linked." : "Not linked yet."} Sent {st.sent} · waiting {st.queued} · failed {st.failed}{st.last_sent ? ` · last sent ${when(st.last_sent)}` : ""}</p>
      {st.errors.map((e) => <p key={e.id} className="mini">{e.kind} {e.ref}: {e.error}</p>)}
      {st.failed > 0 && <button className="btn sm" onClick={async () => { const { error } = await supabase.rpc("batch_sync_retry"); setM(error?.message ?? ""); load(); }}>Retry failed</button>}</>}
    <p className="mini">Paid orders, final invoices with their challan, and every recorded payment reach Batch accounting automatically every minute.</p></div></>);
}
function CreditReminders() {
  const [rows, setRows] = useState<{ partner_id: string; name: string; invoice_id: string; amount: number; days_late: number }[] | null>(null); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => { setRows(((await supabase.rpc("dashboard_overdue")).data as typeof rows) ?? []); }, []);
  useEffect(() => { load(); }, [load]);
  const byPartner = new Map<string, { name: string; amount: number; worst: number; n: number }>();
  for (const r of rows ?? []) { const p = byPartner.get(r.partner_id) ?? { name: r.name, amount: 0, worst: 0, n: 0 }; p.amount += Number(r.amount); p.worst = Math.max(p.worst, r.days_late); p.n += 1; byPartner.set(r.partner_id, p); }
  async function remind(pid: string) { const { error } = await supabase.rpc("send_payment_reminder", { pid }); setMsg({ ok: !error, t: error ? error.message : "Reminder sent" }); load(); }
  return (<><h2>Credit &amp; reminders</h2><p className="sub">Overdue means the invoice is older than the credit days of the partner&apos;s level. Reminders go out in-app and by e-mail, once a day per partner.</p>
    {msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    <div className="card"><table><thead><tr><th>Partner</th><th>Overdue invoices</th><th>Overdue amount</th><th>Days late (worst)</th><th></th></tr></thead><tbody>
      {[...byPartner.entries()].map(([id, p]) => <tr key={id}><td>{p.name}<div className="mini">{id}</div></td><td>{p.n}</td><td>{inr(p.amount)}</td><td>{p.worst}</td><td><button className="btn sm" onClick={() => remind(id)}>Send reminder</button></td></tr>)}
      {rows != null && byPartner.size === 0 && <tr><td colSpan={5}>Nothing is overdue.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="invoices">{(p) => <Inner role={p.role} />}</Shell>; }
