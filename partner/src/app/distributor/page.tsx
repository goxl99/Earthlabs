"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { Kpi, Msg, when } from "@/components/ui";
import { inr } from "@/lib/orders";
import { IN_STATES } from "@/lib/indiaPlaces";
import { referralLink, sourceLabel, dealerActions, pendingUnits, isLowStock, suggestReorder, parseItems } from "@/lib/hybrid";
import { latestByProduct, soldByProduct } from "@/lib/stockReport";
import { askForm, askConfirm, notify, dialogFiles } from "@/lib/dialog";

type SRep = { dealer_id: string; week_start: string; sku: string; sold_units: number; on_hand_units: number; submitted_at: string };
type Dash = { dealers: number; active_dealers: number; orders_total: number; orders_direct: number; orders_generated: number; pending_fulfilment: number; billed: number; collected: number; outstanding: number; overdue: number; credit_exposure: number; low_stock: number };
type Ref = { id: number; business_name: string; contact_name: string | null; phone: string; email: string | null; state: string | null; district: string | null; status: string; token: string; created_at: string };
type CPos = { enabled: boolean; blocked: boolean; approval: string | null; limit: number; days: number; outstanding: number; overdue: number; available: number };
type Dealer = { id: string; name: string; district: string; status: string; orders_90d: number; billed_90d: number };
type Ord = { id: string; dealer_id: string; status: string; total: number; order_source: string; created_at: string };
type OL = { order_id: string; sku: string; units: number; unit_price: number; dispatched_units: number };
type St = { sku: string; batch_ref: string; on_hand: number };
type Lv = { sku: string; reorder_level: number };
type Dsp = { source_challan_no: string | null; id: string; order_id: string; dealer_id: string; dispatched_at: string; vehicle: string | null; lr_no: string | null; doc_no: string | null; file_name: string | null; file_path: string | null };
type Inv = { doc_no: string | null; file_name: string | null; file_path: string | null; id: string; dealer_id: string; order_id: string; issued_on: string; due_on: string; total: number; paid: number; status: string; dealer_marked_on: string | null; dealer_marked_utr: string | null };

function Inner({ me }: { me: string }) {
  const [d, setD] = useState<Dash | null>(null); const [dealers, setDealers] = useState<Dealer[]>([]);
  const [ords, setOrds] = useState<Ord[]>([]); const [ols, setOls] = useState<OL[]>([]); const [stock, setStock] = useState<St[]>([]); const [lv, setLv] = useState<Lv[]>([]); const [invs, setInvs] = useState<Inv[]>([]); const [dsps, setDsps] = useState<Dsp[]>([]); const [srep, setSrep] = useState<SRep[]>([]); const [mine, setMine] = useState<SRep[]>([]); const [myOffers, setMyOffers] = useState<{ id: number; title: string; details: string; valid_to: string | null; active: boolean }[]>([]); const [cpos, setCpos] = useState<Record<string, CPos>>({}); const [contacts, setContacts] = useState<Record<string, { name: string; contact_name: string | null; email: string | null; phone: string | null }>>({}); const [refs, setRefs] = useState<Ref[]>([]); const [names, setNames] = useState<Record<string, string>>({}); const [recv, setRecv] = useState<{ sku: string; batch_ref: string; delta: number; note: string | null; order_id: string | null; at: string }[]>([]); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    setD(((await supabase.rpc("distributor_dashboard")).data as Dash) ?? null);
    const ds = ((await supabase.rpc("my_network")).data as Dealer[]) ?? []; setDealers(ds);
    setOrds(((await supabase.from("dealer_orders").select("id,dealer_id,status,total,order_source,created_at").order("created_at", { ascending: false }).limit(50)).data as Ord[]) ?? []);
    setOls(((await supabase.from("dealer_order_lines").select("order_id,sku,units,unit_price,dispatched_units").limit(500)).data as OL[]) ?? []);
    setStock(((await supabase.from("distributor_stock").select("sku,batch_ref,on_hand").eq("distributor_id", me).order("sku")).data as St[]) ?? []);
    setLv(((await supabase.from("distributor_stock_levels").select("sku,reorder_level").eq("distributor_id", me)).data as Lv[]) ?? []);
    setInvs(((await supabase.from("dealer_invoices").select("id,dealer_id,order_id,issued_on,due_on,total,paid,status,doc_no,file_name,file_path,dealer_marked_on,dealer_marked_utr").order("issued_on", { ascending: false }).limit(100)).data as Inv[]) ?? []);
    setDsps(((await supabase.from("dealer_dispatches").select("id,order_id,dealer_id,dispatched_at,vehicle,lr_no,source_challan_no,doc_no,file_name,file_path").order("dispatched_at", { ascending: false }).limit(100)).data as Dsp[]) ?? []);
    setSrep(((await supabase.from("dealer_stock_reports").select("dealer_id,week_start,sku,sold_units,on_hand_units,submitted_at").order("week_start", { ascending: false }).limit(500)).data as SRep[]) ?? []);
    setMine(((await supabase.from("distributor_stock_reports").select("distributor_id,week_start,sku,sold_units,on_hand_units,submitted_at").eq("distributor_id", me).order("week_start", { ascending: false }).limit(200)).data as unknown as SRep[]) ?? []);
    setRecv(((await supabase.from("distributor_stock_moves").select("sku,batch_ref,delta,note,order_id,at").eq("distributor_id", me).eq("reason", "receipt").order("at", { ascending: false }).limit(50)).data as typeof recv) ?? []);
    supabase.from("distributor_offers").select("id,title,details,valid_to,active").order("created_at", { ascending: false }).then(({ data }) => setMyOffers((data as typeof myOffers) ?? []));
    setCpos(Object.fromEntries(await Promise.all(ds.map(async (x) => [x.id, ((await supabase.rpc("dealer_credit_position", { dealer: x.id })).data as CPos) ?? null] as const))));
    setContacts(Object.fromEntries((((await supabase.rpc("my_dealer_contacts")).data as { id: string; name: string; contact_name: string | null; email: string | null; phone: string | null }[]) ?? []).map((c) => [c.id, c])));
    setRefs(((await supabase.from("dealer_referrals").select("id,business_name,contact_name,phone,email,state,district,status,token,created_at").eq("distributor_id", me).order("created_at", { ascending: false }).limit(100)).data as Ref[]) ?? []);
    setNames(Object.fromEntries((((await supabase.from("skus").select("sku,name").limit(500)).data as { sku: string; name: string }[]) ?? []).map((k) => [k.sku, k.name])));
  }, [me]);
  useEffect(() => { load(); }, [load]);
  const done = (error: { message: string } | null, ok = "Saved") => { setMsg({ ok: !error, t: error ? error.message : ok }); load(); };

  const linkOf = (r: Ref) => referralLink(me, r.token);
  async function shareLink(r: Ref) {
    const link = linkOf(r); navigator.clipboard?.writeText(link).catch(() => {});
    await notify("Registration link", `Send this link to ${r.business_name}${r.contact_name ? ` (${r.contact_name})` : ""}. It opens the registration form with their name, mobile and e-mail already filled in.\n\n${link}\n\nThe link is copied. It stays in the Dealer referrals list below.`);
  }
  async function addDealer() {
    const f = await askForm("Add new dealer", [
      { name: "biz", label: "Business name", required: true }, { name: "contact", label: "Contact person", required: true },
      { name: "ph", label: "Mobile number", required: true }, { name: "mail", label: "E-mail ID", required: true },
      { name: "state", label: "State", type: "select", options: IN_STATES, value: "Gujarat" }, { name: "dist", label: "District (the dealer can change it)" }, { name: "gst", label: "GSTIN (if any)" },
    ], { ok: "Generate registration link", intro: "We make a private registration link for this dealer. When they open it, their name, mobile and e-mail are already filled in. EarthLabs verifies the documents and approves the dealer before the account is activated and linked to you." });
    if (!f) return;
    const { data, error } = await supabase.rpc("refer_dealer", { biz: f.biz, contact: f.contact, ph: f.ph, mail: f.mail, st: f.state, dist: f.dist, gst: f.gst });
    if (error) { setMsg({ ok: false, t: error.message }); return; }
    const link = referralLink(me, (data as { token: string }).token);
    navigator.clipboard?.writeText(link).catch(() => {});
    await notify("Registration link ready", `Send this link to ${f.biz}.\n\n${link}\n\nThe link is copied and is also saved in the Dealer referrals list below, so you can open it again any time.`); load();
  }
  async function newLink(r: Ref) {
    if (!(await askConfirm("Make a new link", `Make a new link for ${r.business_name}? The old link will stop working.`, "Make new link"))) return;
    const { data, error } = await supabase.rpc("reissue_referral", { rid: r.id, withdraw: false }); if (error) { setMsg({ ok: false, t: error.message }); return; }
    const link = referralLink(me, (data as { token: string }).token); navigator.clipboard?.writeText(link).catch(() => {});
    await notify("New registration link", `${link}\n\nThe link is copied.`); load();
  }
  async function withdraw(r: Ref) {
    if (!(await askConfirm("Withdraw invitation", `Withdraw the invitation for ${r.business_name}? The link will stop working. You can make a new one later.`, "Withdraw"))) return;
    const { error } = await supabase.rpc("reissue_referral", { rid: r.id, withdraw: true }); done(error, "Invitation withdrawn");
  }
  async function ask(x: Dealer) {
    const f = await askForm(`Request to EarthLabs: ${x.name}`, [{ name: "k", label: "Request", type: "select", options: ["Dealer reassignment", "Territory change", "Special commercial approval"] }, { name: "note", label: "Reason", required: true }], { ok: "Send request", intro: "Only EarthLabs can reassign a dealer or change territories. Your request goes to Super Admin." });
    if (!f) return;
    const kind = ({ "Dealer reassignment": "dealer_reassign", "Territory change": "territory_change", "Special commercial approval": "special_commercial" } as Record<string, string>)[f.k];
    const { error } = await supabase.rpc("request_partner_change", { kind_: kind, pid: x.id, note: f.note }); done(error, "Request sent to EarthLabs");
  }
  async function putDoc(kind: "invoice" | "challan", ref: string, dealer: string, no: string) {
    const file = dialogFiles.doc; if (!file) return null;
    const path = `${me}/${dealer}/${Date.now()}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
    const up = await supabase.storage.from("dealer-docs").upload(path, file, { contentType: file.type || undefined }); if (up.error) return up.error;
    return (await supabase.rpc("attach_dealer_document", { kind_: kind, ref, path, fname: file.name, number_: no || null })).error;
  }
  const DOC_FIELDS = (what: string) => [{ name: "no", label: `Your ${what} number (as on your own document)` }, { name: "doc", label: `Your ${what} document (PDF or image, on your letterhead)`, type: "file" as const }];
  async function invoice(o: Ord) {
    const mine = ols.filter((l) => l.order_id === o.id);
    const f = await askForm(`Invoice for order ${o.id}`, [
      ...mine.map((l) => ({ name: "p_" + l.sku, label: `${l.sku}: price per unit ex GST (standard ${inr(l.unit_price)}; leave blank to keep it; cannot exceed MRP ÷ 1.18)`, value: "" })),
      ...DOC_FIELDS("invoice")], { ok: "Issue invoice", intro: "The standard price is the dealer's landed price, the same as buying direct from EarthLabs. Based on the dealer's performance you may raise or lower it per product, but never above the MRP. Upload the invoice you made in your own format, letterhead and branding; the dealer can open it." });
    if (!f) return;
    const prices: Record<string, number> = {}; mine.forEach((l) => { const v = f["p_" + l.sku]; if (v && Number(v) > 0) prices[l.sku] = Number(v); });
    const { data, error } = await supabase.rpc("issue_dealer_invoice", { oid: o.id, prices: Object.keys(prices).length ? prices : null }); if (error) return done(error);
    const e2 = await putDoc("invoice", data as string, o.dealer_id, f.no ?? ""); done(e2, `Invoice ${data} issued${dialogFiles.doc ? " with your document" : ""}`);
  }
  async function attachInv(i: Inv) { const f = await askForm(`Your invoice document for ${i.id}`, DOC_FIELDS("invoice").map((x) => (x.type === "file" ? { ...x, required: true } : x)), { ok: "Upload" }); if (!f) return; done(await putDoc("invoice", i.id, i.dealer_id, f.no ?? ""), "Invoice document uploaded"); }
  async function attachCh(d: Dsp) { const f = await askForm(`Your challan document for ${d.id}`, DOC_FIELDS("challan").map((x) => (x.type === "file" ? { ...x, required: true } : x)), { ok: "Upload" }); if (!f) return; done(await putDoc("challan", d.id, d.dealer_id, f.no ?? ""), "Challan document uploaded"); }
  async function openDoc(path: string | null) { if (!path) return; const { data } = await supabase.storage.from("dealer-docs").createSignedUrl(path, 120); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener"); }
  async function receive(i: Inv) {
    const f = await askForm(`Payment received on ${i.id}`, [{ name: "amt", label: "Amount received (Rs)", required: true, value: String(Math.max(i.total - i.paid, 0)) }, { name: "mode", label: "Payment mode", type: "select", options: ["Bank transfer", "UPI", "Cheque", "Cash"] }, { name: "utr", label: "Reference / UTR (optional)" }], { ok: "Record payment", intro: "This stays between you and your dealer. The dealer is notified." });
    if (!f) return; const { error } = await supabase.rpc("record_dealer_payment", { dealer: i.dealer_id, amt: Number(f.amt), mode_: f.mode || "Bank transfer", utr_: f.utr || null, inv_id: i.id, note: null }); done(error, "Payment recorded and the dealer notified");
  }
  /** Opens the distributor's own mail app with a ready message. EarthLabs never e-mails a distributor's dealers on his behalf. */
  function mailDealer(dealerId: string, subject: string, body: string) {
    const c = contacts[dealerId]; if (!c?.email) { setMsg({ ok: false, t: "This dealer has no e-mail on file. Ask EarthLabs to add it, or call the dealer." }); return false; }
    window.location.href = `mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; return true;
  }
  async function setCredit(x: Dealer) {
    const c = cpos[x.id];
    const f = await askForm(`Credit terms for ${x.name}`, [
      { name: "en", label: "Give this dealer credit?", type: "select", options: ["Yes", "No"], value: c?.enabled ? "Yes" : "No" },
      { name: "lim", label: "Credit limit (Rs)", type: "number", min: 0, value: c?.limit ?? 0 }, { name: "days", label: "Credit days", type: "number", min: 0, value: c?.days ?? 0 },
      { name: "terms", label: "Special terms (optional)" },
    ], { ok: "Save credit terms", intro: "You decide whether this dealer gets credit. EarthLabs only sets the overall maximum, and a limit above its approval level is sent to EarthLabs for a quick check." });
    if (!f) return;
    const { data, error } = await supabase.rpc("set_dealer_credit", { dealer: x.id, en: f.en === "Yes", lim: Number(f.lim || 0), days: Number(f.days || 0), opening: 0, deposit: 0, terms: f.terms || null });
    done(error, data === "Pending" ? "Saved. This limit needs EarthLabs approval before credit opens." : "Credit terms saved");
  }
  async function saveOffer(o?: (typeof myOffers)[number], act?: boolean) {
    let f: Record<string, string> | null = null;
    if (act === undefined) {
      f = await askForm(o ? "Edit offer" : "New offer for your dealers", [
        { name: "ttl", label: "Offer title", required: true, value: o?.title ?? "" }, { name: "det", label: "Details (what the dealer gets, minimum order, etc.)", value: o?.details ?? "" }, { name: "until", label: "Valid until (optional, YYYY-MM-DD)", value: o?.valid_to ?? "" },
      ], { ok: "Save offer", intro: "Your dealers see this on their Offers & credit screen. EarthLabs does not send it." });
      if (!f) return;
    }
    const { error } = await supabase.rpc("save_distributor_offer", { oid: o?.id ?? null, ttl: f ? f.ttl : o!.title, det: f ? f.det : o!.details, until: (f ? f.until : o!.valid_to) || null, act: act ?? o?.active ?? true });
    done(error, "Offer saved");
  }
  async function blockCredit(x: Dealer, blocked: boolean) { const { error } = await supabase.rpc("set_dealer_credit_block", { dealer: x.id, blocked_: blocked }); done(error, blocked ? "Credit paused for this dealer" : "Credit resumed"); }
  async function remind(i: Inv) {
    const f = await askForm(`Payment reminder for ${i.id}`, [{ name: "note", label: "Message to the dealer (optional)" }], { ok: "Send reminder", intro: "The dealer sees this in the portal notifications (the bell). To e-mail the dealer too, your own mail app opens with the message ready, so it goes from your own e-mail ID, not from EarthLabs." });
    if (!f) return; const { error } = await supabase.rpc("remind_dealer_payment", { dealer: i.dealer_id, inv_id: i.id, note: f.note || null });
    if (error) { done(error); return; }
    done(null, "Reminder sent in the dealer's notifications");
    const due = Math.max(i.total - i.paid, 0); const c = contacts[i.dealer_id];
    mailDealer(i.dealer_id, `Payment reminder: invoice ${i.doc_no || i.id}`, `Dear ${c?.contact_name || c?.name || "Sir/Madam"},\n\nThis is a reminder that Rs ${due.toLocaleString("en-IN")} is pending on invoice ${i.doc_no || i.id} (order ${i.order_id}).${f.note ? "\n\n" + f.note : ""}\n\nPlease arrange the payment at the earliest.\n\nRegards`);
  }
  async function act(o: Ord, a: string) {
    let why: string | undefined;
    if (["reject", "cancel", "hold"].includes(a)) { const f = await askForm(`${a[0].toUpperCase() + a.slice(1)} order ${o.id}`, [{ name: "why", label: "Reason", required: true }], { ok: "Confirm" }); if (!f) return; why = f.why; }
    const { error } = await supabase.rpc("dealer_order_action", { oid: o.id, act: a, why }); done(error, "Order updated");
  }
  async function dispatch(o: Ord) {
    const mine = ols.filter((l) => l.order_id === o.id && pendingUnits(l.units, l.dispatched_units) > 0);
    if (!mine.length) { setMsg({ ok: false, t: "Nothing is pending on this order" }); return; }
    const f = await askForm(`Dispatch order ${o.id}`, [
      ...mine.flatMap((l) => [{ name: "u_" + l.sku, label: `${l.sku}: units to send (pending ${pendingUnits(l.units, l.dispatched_units)})` }, { name: "b_" + l.sku, label: `${l.sku}: batch (stock: ${stock.filter((x) => x.sku === l.sku).map((x) => `${x.batch_ref} ${x.on_hand}`).join(", ") || "none, add opening stock first"})`, value: [...stock.filter((x) => x.sku === l.sku)].sort((a, b) => b.on_hand - a.on_hand)[0]?.batch_ref ?? "" }]),
      { name: "vehicle", label: "Vehicle no." }, { name: "transporter", label: "Transporter" }, { name: "driver", label: "Driver" }, { name: "lr", label: "LR / docket no." },
      { name: "src", label: "EarthLabs challan number (the challan the goods reached you on)", required: true }, { name: "no", label: "Your own challan number to the dealer", required: true }, { name: "doc", label: "Your challan document (PDF or image, optional)", type: "file" as const },
    ], { ok: "Create challan", intro: "Note both numbers: the EarthLabs challan the material came on, and your own challan to the dealer. Leave units empty for products you are not sending now. Pending units stay on the order for a later challan." });
    if (!f) return;
    const lines = mine.filter((l) => Number(f["u_" + l.sku]) > 0).map((l) => ({ sku: l.sku, units: Math.floor(Number(f["u_" + l.sku])), batch_ref: f["b_" + l.sku] || "UNBATCHED" }));
    const { data, error } = await supabase.rpc("dispatch_dealer_order", { oid: o.id, lines, vehicle_: f.vehicle, transporter_: f.transporter, driver_: f.driver, lr: f.lr, src_challan_: f.src, own_challan_: f.no }); if (error) return done(error);
    const e2 = await putDoc("challan", data as string, o.dealer_id, f.no ?? ""); done(e2, `Challan ${data} created`);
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
  const totals = stock.reduce<Record<string, number>>((m, x) => { m[x.sku] = (m[x.sku] ?? 0) + x.on_hand; return m; }, {});
  const skus = Array.from(new Set([...Object.keys(totals), ...lv.map((x) => x.sku)])).sort();
  async function weeklyUpdate() {
    const wk = new Date(); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7)); const wks = wk.toISOString().slice(0, 10);
    const cur = (k: string) => mine.find((r) => r.sku === k && r.week_start === wks);
    const f = await askForm("Weekly stock update to EarthLabs", skus.flatMap((k) => [{ name: "s_" + k, label: `${k}: units sold on to dealers this week`, value: String(cur(k)?.sold_units ?? "") }, { name: "h_" + k, label: `${k}: units in stock now`, value: String(cur(k)?.on_hand_units ?? totals[k] ?? 0) }]), { ok: "Send update", intro: "Once a week, tell EarthLabs how much you sold on and how much stock you hold. Quantities only; prices and dealer terms stay with you. Sending again in the same week corrects it." });
    if (!f) return;
    const rows = skus.filter((k) => f["s_" + k] !== "" || f["h_" + k] !== "").map((k) => ({ sku: k, sold: Number(f["s_" + k] || 0), on_hand: Number(f["h_" + k] || 0) }));
    if (!rows.length) { setMsg({ ok: false, t: "Enter at least one product" }); return; }
    const { error } = await supabase.rpc("submit_distributor_stock_report", { items: rows }); done(error, "Weekly stock update sent to EarthLabs");
  }
  const invoiced = new Set(invs.map((i) => i.order_id));

  if (!d) return <p>Loading…</p>;
  return (<><h1>Distributor business</h1><p className="sub">Run your dealer network inside EarthLabs policy. Dealer prices, credit, invoices and payments stay between you and your dealers. EarthLabs only needs to know which material went to which dealer. Your dealers see your messages in their portal notifications; any e-mail to a dealer goes from your own e-mail account, never from EarthLabs.</p>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    <div className="kpis"><Kpi label="Dealers" value={d.dealers} note={`${d.active_dealers} active`} /><Kpi label="Orders" value={d.orders_total} note="from your dealers" /><Kpi label="Pending fulfilment" value={d.pending_fulfilment} /><Kpi label="Low stock items" value={d.low_stock} /><Kpi label="Invoiced to dealers" value={inr(d.billed)} /></div>
    <h2>Dealers <button className="btn sm" onClick={addDealer}>Add new dealer</button></h2>
    <div className="card"><table><thead><tr><th>Dealer</th><th>Status</th><th>Orders (90 d)</th><th></th></tr></thead><tbody>
      {dealers.map((x) => <tr key={x.id}><td><b>{x.name}</b><div className="mini">{x.id} · {x.district}</div></td><td>{x.status}</td><td>{x.orders_90d}</td><td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => mailDealer(x.id, "", "")}>E-mail dealer</button> <button className="btn sm" onClick={() => ask(x)}>Ask EarthLabs</button></td></tr>)}
      {dealers.length === 0 && <tr><td colSpan={4}>No dealers are linked to you yet. Refer a dealer; EarthLabs verifies, approves and links them.</td></tr>}</tbody></table></div>
    <h2>Your offers to dealers <button className="btn sm" onClick={() => saveOffer()}>New offer</button></h2><p className="sub">Offers you make to your own dealers. They appear on each dealer's Offers &amp; credit screen, next to EarthLabs offers.</p>
    <div className="card">{myOffers.length === 0 ? <p>You have not made any offer yet.</p> : <table><thead><tr><th>Offer</th><th>Valid until</th><th>Status</th><th></th></tr></thead><tbody>{myOffers.map((o) => <tr key={o.id}><td><b>{o.title}</b><div className="mini">{o.details}</div></td><td>{o.valid_to ?? "Open"}</td><td>{o.active ? "Showing" : "Withdrawn"}</td><td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => saveOffer(o)}>Edit</button> <button className="btn sm" onClick={() => saveOffer(o, !o.active)}>{o.active ? "Withdraw" : "Show again"}</button></td></tr>)}</tbody></table>}</div>
    <h2>Dealer credit</h2><p className="sub">You decide whether each dealer gets credit, how much and for how many days. Dealers see these terms on their own Offers &amp; credit screen.</p>
    <div className="card"><table><thead><tr><th>Dealer</th><th>Credit</th><th className="n">Limit</th><th className="n">Days</th><th className="n">Outstanding</th><th className="n">Available</th><th></th></tr></thead><tbody>
      {dealers.map((x) => { const c = cpos[x.id]; return <tr key={x.id}><td><b>{x.name}</b><div className="mini">{x.id}</div></td><td>{!c ? "—" : c.blocked ? "Paused" : c.approval === "Pending" ? "Waiting for EarthLabs approval" : c.enabled ? "Open" : "No credit"}{c && c.overdue > 0 && <div className="mini" style={{ color: "#b3261e" }}>Overdue {inr(c.overdue)}</div>}</td><td className="n">{c?.enabled ? inr(c.limit) : "—"}</td><td className="n">{c?.enabled ? c.days : "—"}</td><td className="n">{c ? inr(c.outstanding) : "—"}</td><td className="n">{c?.enabled && !c.blocked ? inr(c.available) : "—"}</td>
        <td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => setCredit(x)}>Set credit terms</button>{c?.enabled && <> <button className="btn sm" onClick={() => blockCredit(x, !c.blocked)}>{c.blocked ? "Resume credit" : "Pause credit"}</button></>}</td></tr>; })}
      {dealers.length === 0 && <tr><td colSpan={7}>No dealers are linked to you yet.</td></tr>}</tbody></table></div>
    <h2>Dealer referrals <button className="btn sm" onClick={addDealer}>New referral link</button></h2>
    <p className="sub">Every registration link you make stays here. Open it again, copy it, send it on WhatsApp, or make a fresh one.</p>
    <div className="card"><table><thead><tr><th>Dealer</th><th>Mobile / e-mail</th><th>Status</th><th>Made on</th><th>Registration link</th></tr></thead><tbody>
      {refs.map((r) => <tr key={r.id}><td><b>{r.business_name}</b><div className="mini">{[r.contact_name, r.district, r.state].filter(Boolean).join(" · ")}</div></td><td>{r.phone}<div className="mini">{r.email ?? "—"}</div></td><td>{r.status === "Invited" ? "Link sent, waiting" : r.status === "Registered" ? "Applied" : r.status}</td><td>{when(r.created_at)}</td>
        <td style={{ whiteSpace: "nowrap" }}>{r.status === "Invited" ? <><button className="btn sm" onClick={() => shareLink(r)}>Show / copy link</button> <a className="btn sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/91${r.phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(`Hello ${r.contact_name ?? ""}, please register as an EarthLabs dealer here: ${linkOf(r)}`)}`}>WhatsApp</a> <button className="btn sm" onClick={() => newLink(r)}>New link</button> <button className="btn sm" onClick={() => withdraw(r)}>Withdraw</button></> : r.status === "Expired" ? <button className="btn sm" onClick={() => newLink(r)}>Re-open with new link</button> : "—"}</td></tr>)}
      {refs.length === 0 && <tr><td colSpan={5}>No referral links yet. Use New referral link to invite a dealer.</td></tr>}</tbody></table></div>
    <h2>Dealer orders</h2><p className="sub">Your linked dealers order from you; you never order on their behalf. These orders are visible only to you and the dealer. You accept, dispatch from your own stock (full or partial challans) and invoice the dealer. EarthLabs only sees which material went to which dealer.</p><div className="card"><table><thead><tr><th>Order</th><th>Dealer</th><th>Origin</th><th>Status</th><th>Value</th><th>Pending units</th><th></th></tr></thead><tbody>
      {ords.map((o) => { const pu = ols.filter((l) => l.order_id === o.id).reduce((n, l) => n + pendingUnits(l.units, l.dispatched_units), 0); return <tr key={o.id}><td>{o.id}<div className="mini">{when(o.created_at)} · <Link href={`/doc/?k=dpo&id=${encodeURIComponent(o.id)}`} target="_blank" rel="noopener">Purchase order</Link></div></td><td>{o.dealer_id}</td><td>{sourceLabel(o.order_source)}</td><td>{o.status}</td><td>{inr(o.total)}</td><td>{["Cancelled", "Rejected"].includes(o.status) ? "—" : pu}</td>
        <td style={{ whiteSpace: "nowrap" }}>{dealerActions(o.status).map((a) => <button key={a} className="btn sm" onClick={() => (a === "dispatch" ? dispatch(o) : act(o, a))}>{a[0].toUpperCase() + a.slice(1)}</button>)}{!invoiced.has(o.id) && !["Submitted", "Rejected", "Cancelled"].includes(o.status) && <button className="btn sm" onClick={() => invoice(o)}>Invoice dealer</button>}{invoiced.has(o.id) && <span className="mini"> Invoiced</span>}</td></tr>; })}
      {ords.length === 0 && <tr><td colSpan={7}>No dealer orders yet.</td></tr>}</tbody></table></div>
    <h2>My stock <button className="btn sm" onClick={() => adjust(true)}>Opening stock</button> <button className="btn sm" onClick={() => adjust(false)}>Adjust</button></h2><p className="sub">Batch-wise stock you hold. It grows as soon as EarthLabs dispatches your purchase order on a challan, and falls when you dispatch to dealers. When it runs low, buy from EarthLabs.</p><div className="card"><table><thead><tr><th>Product</th><th>On hand</th><th>Batches</th><th>Reorder level</th><th></th></tr></thead><tbody>
      {skus.map((k) => { const r = lv.find((x) => x.sku === k)?.reorder_level ?? 0; const t = totals[k] ?? 0; const low = isLowStock(t, r); return <tr key={k}><td>{k}</td><td>{t}{low && <b style={{ color: "#b3261e" }}> Low</b>}</td><td>{stock.filter((x) => x.sku === k).map((x) => `${x.batch_ref}: ${x.on_hand}`).join(", ") || "—"}</td><td>{r || "Not set"}</td><td style={{ whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => level(k)}>Set level</button> <button className="btn sm" onClick={() => reorder(k, Math.ceil(suggestReorder(t, r)))}>Order from EarthLabs</button></td></tr>; })}
      {skus.length === 0 && <tr><td colSpan={5}>No stock recorded. Add opening stock, or order from EarthLabs.</td></tr>}</tbody></table></div>
    <h2>Received from EarthLabs</h2><p className="sub">Every EarthLabs delivery challan adds its material to your stock, with the batch.</p><div className="card"><table><thead><tr><th>Received</th><th>EarthLabs challan</th><th>Order</th><th>Product</th><th>Batch</th><th>Units</th></tr></thead><tbody>
      {recv.map((r, i) => <tr key={i}><td>{when(r.at)}</td><td>{(r.note ?? "").replace(/^Received (on EarthLabs challan|from EarthLabs order) /, "") || "—"}</td><td>{r.order_id ?? "—"}</td><td>{r.sku}</td><td>{r.batch_ref}</td><td>{r.delta}</td></tr>)}
      {recv.length === 0 && <tr><td colSpan={6}>Nothing received from EarthLabs yet.</td></tr>}</tbody></table></div>
    <h2>Dispatch challans</h2><p className="sub">Each dispatch creates a challan record. Upload your own challan (your format and letterhead) against it; the dealer can open it.</p><div className="card"><table><thead><tr><th>Challan</th><th>EarthLabs challan</th><th>Dealer</th><th>Order</th><th>Dispatched</th><th>Vehicle / LR</th><th>Your document</th><th></th></tr></thead><tbody>
      {dsps.map((d) => <tr key={d.id}><td>{d.id}{d.doc_no && <div className="mini">Your no. {d.doc_no}</div>}</td><td>{d.source_challan_no || "—"}</td><td>{d.dealer_id}</td><td>{d.order_id}</td><td>{when(d.dispatched_at)}</td><td>{[d.vehicle, d.lr_no && `LR ${d.lr_no}`].filter(Boolean).join(" · ") || "—"}</td><td><Link href={`/doc/?k=dchallan&id=${encodeURIComponent(d.id)}`} target="_blank" rel="noopener">View / print (your brand)</Link><div className="mini">{d.file_path ? <a href="#" onClick={(e) => { e.preventDefault(); openDoc(d.file_path); }}>{d.file_name ?? "Your uploaded copy"}</a> : "No upload"}</div></td><td><button className="btn sm" onClick={() => attachCh(d)}>{d.file_path ? "Replace" : "Upload challan"}</button></td></tr>)}
      {dsps.length === 0 && <tr><td colSpan={8}>No dispatches yet.</td></tr>}</tbody></table></div>
    <h2>My weekly update to EarthLabs <button className="btn sm" onClick={weeklyUpdate}>Update this week</button></h2><p className="sub">Once a week, tell EarthLabs what you sold on to dealers and what you hold. {mine.length ? `Last update ${when(mine[0].submitted_at)}.` : "You have not sent one yet."}</p>
    <h2>Dealer stock and sales (weekly)</h2><p className="sub">Each dealer updates once a week: units sold and units still in stock. A dealer who has not updated for over 8 days is flagged.</p><div className="card"><table><thead><tr><th>Dealer</th><th>Latest week</th><th>Product</th><th>Sold</th><th>In stock</th><th>Sold, last 4 weeks</th><th>Updated</th></tr></thead><tbody>
      {dealers.map((dl) => { const rows = srep.filter((r) => r.dealer_id === dl.id); const w = rows.length ? rows.reduce((m, r) => (r.week_start > m ? r.week_start : m), rows[0].week_start) : ""; const lat = latestByProduct(rows, names); const s4 = soldByProduct(rows, names); const old = !rows.length || (Date.now() - Math.max(...rows.map((r) => new Date(r.submitted_at).getTime()))) / 864e5 > 8;
        const first = (
          <><td rowSpan={Math.max(lat.length, 1)}>{dl.name}<div className="mini">{dl.id}</div></td><td rowSpan={Math.max(lat.length, 1)}>{w ? when(w) : "—"}</td></>);
        const tail = <td rowSpan={Math.max(lat.length, 1)}>{rows.length ? when(rows.reduce((m, r) => (r.submitted_at > m ? r.submitted_at : m), rows[0].submitted_at)) : "Never"}{old && <div className="mini" style={{ color: "#b3261e" }}>Update overdue</div>}</td>;
        if (!lat.length) return <tr key={dl.id}>{first}<td>—</td><td>—</td><td>—</td><td>—</td>{tail}</tr>;
        return lat.map((x, i) => <tr key={dl.id + x.sku}>{i === 0 && first}<td>{x.name}<div className="mini">{x.sku}</div></td><td>{x.sold}</td><td>{x.hand}</td><td>{s4.find((y) => y.sku === x.sku)?.sold ?? 0}</td>{i === 0 && tail}</tr>); })}
      {dealers.length === 0 && <tr><td colSpan={7}>No dealers linked yet.</td></tr>}</tbody></table></div>
    <h2>Dealer-wise ledger</h2><p className="sub">What each dealer has been billed, what has come in, and what is still to be collected.</p><div className="card"><table><thead><tr><th>Dealer</th><th>Billed</th><th>Received</th><th>To collect</th><th>Overdue</th><th>Says paid</th></tr></thead><tbody>
      {[...new Set(invs.map((i) => i.dealer_id))].map((dl) => { const x = invs.filter((i) => i.dealer_id === dl && i.status !== "Cancelled"); const billed = x.reduce((n, i) => n + Number(i.total), 0); const got = x.reduce((n, i) => n + Number(i.paid), 0); const over = x.filter((i) => i.status !== "Paid" && i.due_on < new Date().toISOString().slice(0, 10)).reduce((n, i) => n + Number(i.total) - Number(i.paid), 0); const claimed = x.filter((i) => i.dealer_marked_on && i.status !== "Paid").length; return <tr key={dl}><td>{dl}</td><td>{inr(billed)}</td><td>{inr(got)}</td><td><b>{inr(billed - got)}</b></td><td>{inr(over)}</td><td>{claimed ? `${claimed} invoice(s)` : "—"}</td></tr>; })}
      {invs.length === 0 && <tr><td colSpan={6}>No dealer invoices yet.</td></tr>}</tbody></table></div>
    <h2>Dealer invoices and collections</h2><p className="sub">Create the invoice when you dispatch and send it to the dealer. Credit and payment terms are between you and your dealer; EarthLabs does not track them. Record what you receive, or send a reminder; the dealer is notified.</p><div className="card"><table><thead><tr><th>Invoice</th><th>Dealer</th><th>Order</th><th>Issued</th><th>Total</th><th>Paid</th><th>Status</th><th></th></tr></thead><tbody>
      {invs.map((i) => <tr key={i.id}><td>{i.id}{i.doc_no && <div className="mini">Your no. {i.doc_no}</div>}<div className="mini"><Link href={`/doc/?k=dinvoice&id=${encodeURIComponent(i.id)}`} target="_blank" rel="noopener">View / print (your brand)</Link>{i.file_path ? <> · <a href="#" onClick={(e) => { e.preventDefault(); openDoc(i.file_path); }}>Your uploaded copy</a></> : null}</div></td><td>{i.dealer_id}</td><td>{i.order_id}</td><td>{when(i.issued_on)}</td><td>{inr(i.total)}</td><td>{inr(i.paid)}</td><td>{i.status}{i.dealer_marked_on && i.status !== "Paid" && <div className="mini">Dealer says paid{i.dealer_marked_utr ? ` (${i.dealer_marked_utr})` : ""}: confirm</div>}</td><td style={{ whiteSpace: "nowrap" }}>{i.status !== "Paid" && <><button className="btn sm" onClick={() => attachInv(i)}>{i.file_path ? "Replace document" : "Upload invoice"}</button> <button className="btn sm" onClick={() => receive(i)}>Record payment</button> <button className="btn sm" onClick={() => remind(i)}>Send reminder</button></>}</td></tr>)}
      {invs.length === 0 && <tr><td colSpan={8}>No dealer invoices yet.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="distributor">{(p) => (p.role === "distributor" && p.partner_id ? <Inner me={p.partner_id} /> : <Msg>This screen is for distributors.</Msg>)}</Shell>; }
