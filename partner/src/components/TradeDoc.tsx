"use client";
import { useEffect, useState } from "react";
import { inr } from "@/lib/orders";
import { baseKind, brandColor, docTitle, gstPct, isDealerDoc, isIntra, isVendorDoc, issuerIsPartner, numberLabel, rupeesInWords, verifiable, type Brand, type Doc } from "@/lib/tradeDoc";
import { qrSvg, verifyDocUrl } from "@/lib/qr";

const n = (v: unknown) => Number(v ?? 0);
const dt = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const m2 = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const stateCodes: Record<string, string> = { gujarat: "24", maharashtra: "27", rajasthan: "08", "madhya pradesh": "23", karnataka: "29", delhi: "07", "tamil nadu": "33", "uttar pradesh": "09" };
const withCode = (s?: string | null, c?: string | null) => (s ? `${s}${c || stateCodes[s.toLowerCase()] ? ` (${c || stateCodes[s.toLowerCase()]})` : ""}` : "");

/**
 * One constant corporate frame for every document: Tax Invoice, Proforma, Delivery Challan, Purchase Order and the vendor documents.
 * Only the issuer's logo, details and bank change. A centred QR code confirms the number against the EarthLabs register.
 */
export default function TradeDoc({ d }: { d: Doc }) {
  const k = baseKind(d.kind), x = d.doc, p = d.partner, dealerDoc = isDealerDoc(d.kind);
  const co = d.company as Brand & { legal_name?: string };
  const pb: Brand = d.partner_brand ?? {};
  const vendorDoc = isVendorDoc(k);
  const fromPartner = issuerIsPartner(k);          // purchase orders and dispatch notes: the partner orders, the other side supplies
  const issuerPartner = fromPartner || dealerDoc;   // whose logo, colour and details lead the document
  const cpt = d.counterparty;
  const issuer: Brand = issuerPartner ? { color: pb.color, legal_name: pb.legal_name || p.name, address: pb.address || p.address || "", state: pb.state || p.state || "", state_code: pb.state_code, gstin: pb.gstin || p.gstin || "", pan: pb.pan, email: pb.email || p.email || "", logo: pb.logo, bank: pb.bank } : { ...co, logo: co.logo || (typeof window === "undefined" ? "" : `${window.location.pathname.split("/doc")[0]}/logo.png`) };
  const other: Brand = cpt ? { legal_name: cpt.name, address: cpt.address || [cpt.district, cpt.state].filter(Boolean).join(", "), state: cpt.state || "", gstin: cpt.gstin || "", email: cpt.email || "" } : fromPartner ? { ...co } : { legal_name: pb.legal_name || p.name, address: p.address || [p.district, p.state].filter(Boolean).join(", "), state: p.state || "", state_code: pb.state_code, gstin: p.gstin || "", email: p.email || "" };
  const supply = k === "invoice" ? String(x.supply_state ?? "") : (other.state || "");
  const intra = isIntra(issuer.state || "Gujarat", supply || issuer.state || "Gujarat");
  const taxable = n(x.taxable) - (k === "invoice" || vendorDoc ? 0 : n(x.discount));
  const total = n(x.total);
  const tax = k === "invoice" ? n(x.cgst) + n(x.sgst) + n(x.igst) : n(x.gst);
  const pct = gstPct(k === "invoice" ? n(x.taxable) : taxable, tax) || 18;
  const challan = k === "challan", dispatchNote = k === "vdn";
  const noPrices = challan || dispatchNote;
  const half = Math.round(tax * 50) / 100;
  const title = docTitle(d.kind);
  const colour = brandColor(issuer.color);
  const ref = k === "invoice" ? `Order ${String(x.ref ?? x.order_id)}` : vendorDoc ? `Release order ${String(x.ref ?? x.order_id)}` : "";
  const bank = issuer.bank ?? {};
  const paid = n(x.paid), balance = n(x.balance), settled = k === "invoice" && balance <= 0.005;
  const [qr, setQr] = useState("");
  const number = String(x.number ?? "");
  useEffect(() => {
    if (!verifiable(k) || dealerDoc || !number) return;
    const base = window.location.pathname.replace(/\/doc\/?$/, "");
    qrSvg(verifyDocUrl(window.location.origin, base, number)).then(setQr).catch(() => setQr(""));
  }, [k, number, dealerDoc]);
  const noteLines: string[] = challan ? ["Goods dispatched against the order above. Please check quantity and condition on receipt and report any difference within 48 hours.", dealerDoc ? "Batch numbers are listed against each item." : "Batch and QA/QC status are drawn from the EarthLabs Batch Management system."]
    : dispatchNote ? ["Material dispatched against the purchase order above. Quantity and quality are subject to inspection on receipt.", "The supplier's tax invoice must quote the purchase order number."]
    : k === "rpo" ? ["This purchase order is released under the agreed rate and lead time. Dispatch follows the payment terms recorded against it.", "GST, where applicable, is charged extra on the supplier's tax invoice."]
    : k === "po" && dealerDoc ? ["This purchase order is a request to supply from your distributor stock, subject to availability and acceptance.", "Prices are the dealer landed prices. The final invoice may differ as agreed with the distributor, and never exceeds the printed MRP."]
    : k === "po" ? ["This purchase order is a request to supply, subject to stock, payment verification and the signed partner agreement.", `${pct}% GST applies as per HSN. ${intra ? "Intra-state supply." : "Inter-state supply."}`]
    : k === "invoice" ? [
      dealerDoc ? "Goods are not to be sold above the MRP printed against each item." : "Goods once sold will not be taken back except for manufacturing defects reported within 7 days.",
      dealerDoc ? "Interest may be charged on overdue payments as agreed between the supplier and the buyer." : "Interest may be charged on overdue payments as agreed.",
      dealerDoc ? "Subject to the jurisdiction of the supplier's city." : "Subject to Vadodara jurisdiction.",
      dealerDoc ? `Payment terms as agreed between the supplier and the buyer${x.due_on ? `; due ${dt(x.due_on)}` : ""}. Delivery timeline and freight as mutually agreed.` : d.credit_days > 0 ? `Payment due ${d.credit_days} days from the invoice date. Delivery timeline and freight as mutually agreed.` : "Payment received before dispatch under pay-and-carry unless a balance is shown. Delivery timeline and freight as mutually agreed."]
    : [k === "proforma" ? "This is a proforma invoice. It is not a demand for payment under GST; the tax invoice is issued when the goods are dispatched." : `This invoice is issued against order ${String(x.order_id)}.`,
      intra ? `CGST @ ${pct / 2}% + SGST @ ${pct / 2}% charged. Intra-state supply (${issuer.state || "Gujarat"} to ${other.state || issuer.state || "Gujarat"}).` : `IGST @ ${pct}% charged. Inter-state supply.`,
      "Payment terms, delivery timeline and freight as mutually agreed."];
  const signBlocks = k === "po" || (dealerDoc && challan);
  const showMrp = dealerDoc && k === "invoice";
  const splitCols = k === "invoice";                // GST invoices split CGST/SGST per line; orders show one GST amount
  const cols = vendorDoc ? (dispatchNote ? 4 : 6) : challan ? 5 : splitCols ? (intra ? 9 : 8) + (showMrp ? 1 : 0) : 9;
  const billLabel = dispatchNote ? "CONSIGNEE" : fromPartner || k === "rpo" ? "SUPPLIER" : challan ? "SHIP TO" : "BILL TO";
  const deliverTo = fromPartner || k === "rpo" ? [issuer.legal_name, issuer.address].filter(Boolean).join(", ") : "Same as billing address";
  const det: [string, string][] = [[numberLabel(d.kind), number], ["Date", dt(x.date)]];
  if (k === "invoice" || k === "po" || challan) det.push(["Order no.", String(x.order_id ?? "")]);
  if (ref && k !== "invoice") det.push(["Reference", ref.replace(/^Order /, "")]);
  if (challan && x.source_challan_no) det.push(["EarthLabs challan", String(x.source_challan_no)]);
  if (k === "invoice" && x.challan_no) det.push(["Challan", String(x.challan_no)]);
  if (x.vehicle || x.lr_no) det.push(["Vehicle / LR", [x.vehicle, x.lr_no].filter(Boolean).join(" / ")]);
  if ((k === "po" || k === "rpo") && x.eta_from) det.push(["Expected", x.eta_to && x.eta_to !== x.eta_from ? `${dt(x.eta_from)} to ${dt(x.eta_to)}` : dt(x.eta_from)]);
  if (dealerDoc && k === "invoice" && x.due_on) det.push(["Due date", dt(x.due_on)]);
  if (!vendorDoc) det.push(["Place of supply", withCode(supply || other.state)]);
  const rows = d.lines.map((l) => { const base = k === "invoice" ? l.amount : l.amount * (taxable / Math.max(n(x.taxable), 1)); const t = Math.round(base * pct) / 100; return { l, base, t }; });
  const sum = rows.reduce((a, r) => ({ u: a.u + n(r.l.units), b: a.b + r.base, t: a.t + r.t }), { u: 0, b: 0, t: 0 });
  const priced = !vendorDoc && !challan;
  return (
    <article className="tdoc" aria-label={title} style={{ ["--tt" as string]: colour, ["--tl" as string]: `color-mix(in srgb, ${colour} 9%, #ffffff)` }}>
      <div className="tdoc-pad">
        <header className="tdoc-head">
          <div className="tdoc-logo">{issuer.logo ? <img src={issuer.logo} alt={issuer.legal_name || "Logo"} /> : null}{settled && <div className="tdoc-stamp">PAID</div>}</div>
          <div className="tdoc-co"><h2>{issuer.legal_name}</h2>
            <div>{issuer.address}</div>
            {(issuer.gstin || issuer.pan) && <div>{issuer.gstin ? `GSTIN ${issuer.gstin}` : ""}{issuer.gstin && issuer.pan ? "   |   " : ""}{issuer.pan ? `PAN ${issuer.pan}` : ""}</div>}
            {issuer.email && <div>{issuer.email}</div>}</div>
          <div className="tdoc-title"><h1>{title.toUpperCase()}</h1>{k === "invoice" && <div className="tdoc-orig">ORIGINAL FOR RECIPIENT</div>}</div>
        </header>
        <section className="tdoc-boxes">
          <div><h3>{billLabel}</h3><div className="tdoc-bx"><b>{other.legal_name}</b>{other.address && <div>{other.address}</div>}{other.gstin && <div>GSTIN: {other.gstin}</div>}{other.state && <div>State: {withCode(other.state, other.state_code)}</div>}{other.email && <div>Email: {other.email}</div>}</div></div>
          <div><h3>DELIVER TO</h3><div className="tdoc-bx">{deliverTo}</div></div>
          <div><h3>DOCUMENT DETAILS</h3><div className="tdoc-bx">{det.map(([a, b]) => <div key={a}>{a}: {b}</div>)}</div></div>
        </section>
        <table className="tdoc-lines"><thead><tr><th>#</th><th>{vendorDoc || challan ? "Item" : "Description of goods"}</th>
          {vendorDoc ? <><th>Unit</th><th>Qty</th>{!dispatchNote && <><th>Rate</th><th>Amount</th></>}</> : <><th>HSN</th>{k !== "invoice" && <th>Cartons</th>}<th>Qty</th>{!challan && <><th>Rate</th>{showMrp && <th>MRP</th>}<th>Taxable value</th>{splitCols ? (intra ? <><th>CGST</th><th>SGST</th></> : <th>IGST</th>) : <th>GST {pct}%</th>}<th>Total</th></>}</>}</tr></thead>
          <tbody>{rows.map(({ l, base, t }, i) => {
            if (vendorDoc) return <tr key={l.sku}><td>{i + 1}</td><td>{l.name}</td><td>{l.unit || "—"}</td><td>{l.units}</td>{!dispatchNote && <><td>{m2(l.unit_price)}</td><td>{m2(l.amount)}</td></>}</tr>;
            const tx = (amt: number, r: number) => (splitCols ? <td><div>{r}%</div><div>{m2(amt)}</div></td> : <td>{m2(amt)}</td>);
            return <tr key={l.sku}><td>{i + 1}</td><td>{l.name}</td><td>{l.hsn ?? "340130"}</td>{k !== "invoice" && <td>{l.cartons ?? ""}</td>}<td>{l.units}</td>
              {!challan && <><td>{m2(l.unit_price)}</td>{showMrp && <td>{l.mrp ? m2(l.mrp) : ""}</td>}<td>{m2(base)}</td>{splitCols ? (intra ? <>{tx(t / 2, pct / 2)}{tx(t / 2, pct / 2)}</> : tx(t, pct)) : <td>{m2(t)}</td>}<td><b>{m2(base + t)}</b></td></>}</tr>;
          })}{d.lines.length === 0 && <tr><td colSpan={cols}>No lines.</td></tr>}
            {d.lines.length > 0 && !vendorDoc && <tr className="tdoc-tot"><td /><td>Total</td><td />{k !== "invoice" && <td />}<td>{sum.u}</td>{priced && <><td />{showMrp && <td />}<td>{m2(sum.b)}</td>{splitCols ? (intra ? <><td>{m2(sum.t / 2)}</td><td>{m2(sum.t / 2)}</td></> : <td>{m2(sum.t)}</td>) : <td>{m2(sum.t)}</td>}<td>{m2(sum.b + sum.t)}</td></>}</tr>}</tbody></table>
        {!noPrices && <section className="tdoc-sum">
          <div className="tdoc-words"><h3>AMOUNT IN WORDS</h3><b>{rupeesInWords(total)}</b>
            {!fromPartner && !vendorDoc && Array.isArray(x.applied) && x.applied.length > 0 && <div className="tdoc-sub">Schemes applied: {(x.applied as { name?: string }[]).map((a) => a.name).join(", ")}</div>}
            {(!fromPartner && !challan && !vendorDoc && (bank.account_no || bank.bank)) && <><h3 style={{ marginTop: 16 }}>BANK DETAILS</h3><div>Account name: {bank.account_name}</div><div>Bank: {bank.bank}</div><div>Account no.: {bank.account_no}</div><div>IFSC: {bank.ifsc}</div></>}</div>
          <table><tbody>
            {vendorDoc ? <tr><td>Order value (before GST)</td><td>{m2(total)}</td></tr> : <>
              <tr><td>Taxable value</td><td>{m2(taxable)}</td></tr>
              {intra ? <><tr><td>CGST</td><td>{m2(k === "invoice" ? n(x.cgst) : half)}</td></tr><tr><td>SGST</td><td>{m2(k === "invoice" ? n(x.sgst) : half)}</td></tr></> : <tr><td>IGST</td><td>{m2(tax)}</td></tr>}</>}
            <tr className="tdoc-total"><td>GRAND TOTAL (Rs.)</td><td>{m2(total)}</td></tr>
            {k === "invoice" && paid > 0 && <><tr><td>Amount received</td><td>{m2(paid)}</td></tr><tr className="tdoc-due"><td>Balance due</td><td>{m2(balance)}</td></tr></>}</tbody></table>
        </section>}
        {challan && !dealerDoc && <section className="tdoc-qc"><h3>BATCH &amp; QA/QC</h3>
          {d.qc ? <div className="tdoc-bank"><div><span>BATCH CODE</span><b>{d.qc.batch_ref}</b></div><div><span>QA/QC STATUS</span><b>{(d.qc.qc_status || "").toUpperCase()}</b></div><div><span>PRODUCT</span><b>{d.qc.product}</b></div><div><span>BATCH SIZE</span><b>{d.qc.qty} L</b></div></div>
            : <div>{x.batch_ref ? `Batch ${String(x.batch_ref)}: QA/QC status not yet synced from the Batch system.` : "No batch recorded on this dispatch."}</div>}</section>}
        {signBlocks && <section className="tdoc-sign"><div><h3>{k === "po" ? "DELIVERY & TERMS" : "RECEIVED BY"}</h3><div className="tdoc-bx">
          {k === "po" ? <><div><b>Deliver to:</b> {issuer.legal_name}, {issuer.address}</div><div><b>Payment terms:</b> As agreed with the supplier</div>{x.eta_from && <div><b>Needed by:</b> {dt(x.eta_from)}</div>}</> : <><div>Name and signature of receiver</div><div className="tdoc-line" /><div>Date and stamp</div></>}</div></div>
          <div><h3>FOR {String(issuer.legal_name).toUpperCase()}</h3><div className="tdoc-bx"><div className="tdoc-line" /><div>Authorised signatory</div></div></div></section>}
        <section className="tdoc-terms"><div><h3>TERMS &amp; CONDITIONS</h3><ol>{noteLines.map((t, i) => <li key={i}>{t}</li>)}</ol>
          {!signBlocks && <p className="tdoc-italic">This is a computer-generated document and does not require a signature.</p>}</div>
          {qr && <div className="tdoc-verify"><div dangerouslySetInnerHTML={{ __html: qr }} /><div className="tdoc-verify-cap">Scan to verify {number}</div></div>}</section>
      </div>
      <footer className="tdoc-foot"><span>{number} | {signBlocks ? issuer.legal_name : "Computer generated document, no signature required"}</span><span>{[issuer.gstin && `GSTIN ${issuer.gstin}`, issuer.email].filter(Boolean).join("  ·  ")}</span></footer>
    </article>
  );
}
void inr;
