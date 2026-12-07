"use client";
import type { Doc } from "@/lib/tradeDoc";
import { rupeesInWords } from "@/lib/tradeDoc";

const num = (v: unknown) => Number(v ?? 0);
const txt = (v: unknown) => String(v ?? "").trim();
const m2 = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");

/** "1. ORDER\n1.1  text" into sections of numbered clauses. */
function parseTerms(t: string) {
  const out: { title: string; clauses: [string, string][] }[] = [];
  for (const raw of t.split("\n")) {
    const l = raw.trim(); if (!l) continue;
    const h = l.match(/^(\d+)\.\s+([A-Z][A-Z ,&/()-]+)$/); const c = l.match(/^(\d+\.\d+)\s+(.*)$/);
    if (h) out.push({ title: `${h[1]}. ${h[2]}`, clauses: [] });
    else if (c && out.length) out[out.length - 1].clauses.push([c[1], c[2]]);
    else if (out.length) { const last = out[out.length - 1]; if (last.clauses.length) last.clauses[last.clauses.length - 1][1] += " " + l; }
  }
  return out;
}
const CSS = `
.cpo{--g:#1d5c5a;--gl:#eef4f2;--ln:#cfd9d6;background:#fff;color:#1b1b1b;max-width:860px;font:12.5px/1.45 "DejaVu Sans",Verdana,Arial,sans-serif;border:1px solid var(--ln);position:relative;overflow:hidden}
.cpo *{box-sizing:border-box}
.cpo-top{background:var(--g);color:#fff;display:flex;justify-content:space-between;padding:9px 28px;font-size:11.5px;font-weight:700;letter-spacing:.4px}
.cpo-top span{font-weight:400}
.cpo-body{padding:22px 28px 10px}
.cpo-head{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;margin-bottom:16px}
.cpo-head h1{margin:0;font-size:30px;font-weight:700;color:var(--g);letter-spacing:.5px}
.cpo-head small{color:#666;font-size:10.5px}
.cpo-head img{height:46px;display:block;margin-bottom:8px}
.cpo-meta td{padding:1px 0 1px 12px;font-size:12px}.cpo-meta td:first-child{font-weight:700;padding-left:0;padding-right:10px;white-space:nowrap}
.cpo-parties{display:grid;grid-template-columns:1fr 1fr 1fr;border:1px solid var(--ln);background:var(--gl);margin-bottom:14px}
.cpo-parties>div{padding:9px 11px;border-right:1px solid var(--ln);font-size:11.5px}.cpo-parties>div:last-child{border-right:0}
.cpo-parties h4{margin:0 0 4px;font-size:10px;letter-spacing:.8px;color:var(--g)}.cpo-parties b{font-size:12px}
.cpo-items{width:100%;border-collapse:collapse;margin-bottom:10px}
.cpo-items th{background:var(--g);color:#fff;font-size:10.5px;letter-spacing:.5px;padding:7px 6px;text-align:right}
.cpo-items td{border:1px solid var(--ln);padding:8px 6px;text-align:right;font-size:12px;vertical-align:top}
.cpo-items th:nth-child(1),.cpo-items td:nth-child(1){text-align:center;width:30px}.cpo-items th:nth-child(2),.cpo-items td:nth-child(2){text-align:left}
.cpo-items td:nth-child(5),.cpo-items th:nth-child(5){text-align:center}
.cpo-sum{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;margin-bottom:14px}
.cpo-words{font-size:12px;padding-top:6px}.cpo-words b{display:block;font-size:10px;letter-spacing:.8px;color:var(--g)}
.cpo-tot{border:1px solid var(--ln);min-width:270px}
.cpo-tot div{display:flex;justify-content:space-between;padding:5px 10px;font-size:12px}
.cpo-tot .gt{background:var(--g);color:#fff;font-size:14px;font-weight:700}
.cpo h3{margin:14px 0 0;background:var(--g);color:#fff;font-size:11px;letter-spacing:.8px;padding:6px 10px;break-after:avoid}
.cpo-kv{width:100%;border-collapse:collapse}
.cpo-kv td{border:1px solid var(--ln);padding:5px 9px;vertical-align:top;white-space:pre-line;font-size:12px}
.cpo-kv td:first-child{width:25%;background:var(--gl);color:var(--g);font-weight:700;font-size:10.5px;letter-spacing:.4px;text-transform:uppercase}
.cpo-terms h5{margin:10px 0 3px;font-size:11.5px;color:var(--g);break-after:avoid}
.cpo-terms div.cl{display:flex;gap:8px;padding:1.5px 0;font-size:12px;break-inside:avoid}.cpo-terms div.cl b{min-width:30px;color:#555}
.cpo-ack{border:1.5px solid var(--g);margin-top:16px;padding:10px 12px;break-inside:avoid}
.cpo-ack h4{margin:0 0 4px;color:var(--g);font-size:11px;letter-spacing:.8px}
.cpo-ack .ln{display:flex;gap:28px;margin-top:16px;font-size:12px}.cpo-ack .ln div{flex:1;border-top:1px solid #777;padding-top:3px;color:#444}
.cpo-foot{margin-top:18px;border-top:1px solid var(--ln);padding:8px 28px 12px;color:#666;font-size:10.5px;display:flex;justify-content:space-between;gap:12px}
.cpo-wm{position:absolute;left:0;right:0;top:330px;text-align:center;font-size:130px;font-weight:700;color:rgba(200,40,40,.10);transform:rotate(-30deg);pointer-events:none;letter-spacing:10px}
@media print{.cpo{border:0;max-width:none}.cpo *{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;

/** A corporate purchase order: header band, parties, items, totals, commercial terms, specification, terms and conditions, vendor acknowledgement. */
export default function CorporatePO({ d, logo }: { d: Doc; logo?: string }) {
  const x = d.doc, co = d.company as Record<string, string | undefined>, p = d.partner;
  const l = d.lines[0];
  const taxable = num(x.taxable), gst = num(x.gst_amount), total = num(x.grand_total), pct = num(x.gst_pct);
  const draft = txt(x.status) === "Pending approval";
  const number = txt(x.number);
  const spec = txt(x.category_spec).split("\n").filter(Boolean).map((s) => { const i = s.indexOf(": "); return i > 0 && i < 40 ? [s.slice(0, i), s.slice(i + 2)] : ["", s]; });
  const docs = txt(x.required_documents).split(/;\s*/).filter(Boolean);
  const terms = parseTerms(txt(x.terms)); const special = txt(x.category_terms).split("\n").filter(Boolean);
  const cat = txt(x.category);
  const delivery = x.eta_from ? `By ${dt(x.eta_from)}. ${txt(x.delivery_terms)}` : txt(x.delivery_terms);
  const kv: [string, string][] = ([
    ["Payment terms", txt(x.payment_terms)],
    ["Delivery", delivery],
    ["Delivery date", x.eta_from ? dt(x.eta_from) : x.lead_days ? `${txt(x.lead_days)} days from the date this PO is approved and released (exact date will be stated on the approved PO)` : "To be stated on the approved PO"],
    ["Quantity tolerance", x.qty_tolerance_pct != null ? `±${txt(x.qty_tolerance_pct)}% on the ordered quantity` : ""],
    ["Rate validity", x.rate_valid_until ? `As per vendor quotation, valid until ${dt(x.rate_valid_until)}` : ""],
    ["Freight / packing", "Included in the rate unless stated otherwise"],
  ] as [string, string][]).filter((r) => r[1]);
  const kv2: [string, string][] = ([
    ["Specification", cat ? "As per EarthLabs approved drawing / sample. Item specification is below." : ""],
    ["Packing and labelling", txt(x.packaging_requirements)],
    ["Minimum shelf life", txt(x.min_shelf_life)],
    ["Inspection", txt(x.inspection_terms)],
    ["Documents to submit", docs.map((s, i) => `${i + 1}. ${s}`).join("\n") + (docs.length ? "\nUpload on the EarthLabs vendor portal before or at dispatch. Each COA must show the batch/lot no., manufacturing date and each result against its specification limit." : "")],
  ] as [string, string][]).filter((r) => r[1].trim());
  const refLine = [txt(x.rfq_ref), txt(x.quote_ref)].filter(Boolean).join(" / ");
  return (
    <article className="cpo" aria-label="Purchase Order">
      <style>{CSS}</style>
      {draft && <div className="cpo-wm">DRAFT</div>}
      <div className="cpo-top"><b>{txt(co.legal_name).toUpperCase()}</b><span>PURCHASE ORDER {number}</span></div>
      <div className="cpo-body">
        <header className="cpo-head">
          <div>{logo && <img src={logo} alt="EarthLabs" />}<h1>PURCHASE ORDER</h1><small>Original for vendor</small></div>
          <table className="cpo-meta"><tbody>
            <tr><td>PO No.</td><td>{number}</td></tr><tr><td>PO Date</td><td>{dt(x.date)}</td></tr>
            {txt(x.status) && <tr><td>Status</td><td>{txt(x.status)}</td></tr>}
            {refLine && <tr><td>Ref</td><td>{refLine}</td></tr>}
            {txt(x.vendor_ref) && <tr><td>Vendor ref</td><td>{txt(x.vendor_ref)}</td></tr>}
          </tbody></table>
        </header>
        <section className="cpo-parties">
          <div><h4>VENDOR</h4><b>{p.name}</b><div>Vendor ID: {p.id}</div>{p.contact && <div>Contact: {p.contact}</div>}{p.phone && <div>Phone: {p.phone}</div>}{p.email && <div>Email: {p.email}</div>}{p.address && <div>{p.address}</div>}<div>GSTIN: {p.gstin || "to be confirmed"}</div></div>
          <div><h4>BILL TO</h4><b>{txt(co.legal_name)}</b><div>{txt(co.address)}</div>{co.gstin && <div>GSTIN: {co.gstin}</div>}{co.cin && <div>CIN: {co.cin}</div>}</div>
          <div><h4>SHIP TO (DELIVERY AT)</h4><b>{txt(co.legal_name)}</b><div>{txt(x.ship_to) || txt(co.address)}</div><div>Receiving: Stores / QA-QC, Ranoli plant</div></div>
        </section>
        <table className="cpo-items"><thead><tr><th>#</th><th>ITEM / DESCRIPTION</th><th>HSN/SAC</th><th>QTY</th><th>UNIT</th><th>RATE (₹)</th><th>GST %</th><th>AMOUNT (₹)</th></tr></thead>
          <tbody>{l && <tr><td>1</td><td><b>{l.name}</b><div style={{ fontSize: 10.5, color: "#666" }}>Item code {l.sku}</div></td><td>{l.hsn || "TBC"}</td><td>{Number(l.units).toLocaleString("en-IN")}</td><td>{l.unit || "—"}</td><td>{m2(l.unit_price)}</td><td>{pct}</td><td>{m2(l.amount)}</td></tr>}</tbody></table>
        <section className="cpo-sum">
          <div className="cpo-words"><b>AMOUNT IN WORDS</b>{rupeesInWords(total)}</div>
          <div className="cpo-tot"><div><span>Taxable value</span><span>{m2(taxable)}</span></div><div><span>GST ({pct}%)</span><span>{m2(gst)}</span></div><div className="gt"><span>Grand total (₹)</span><span>{m2(total)}</span></div></div>
        </section>
        <h3>COMMERCIAL TERMS</h3><table className="cpo-kv"><tbody>{kv.map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
        <h3>PACKING AND DOCUMENTS REQUIRED</h3><table className="cpo-kv"><tbody>{kv2.map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
        {spec.length > 0 && <><h3>ITEM SPECIFICATION{cat ? `: ${cat.toUpperCase()}` : ""}</h3><table className="cpo-kv"><tbody>{spec.map(([a, b], i) => <tr key={i}>{a ? <><td>{a}</td><td>{b}</td></> : <td colSpan={2}>{b}</td>}</tr>)}</tbody></table></>}
        {terms.length > 0 && <><h3>TERMS AND CONDITIONS</h3><div className="cpo-terms">{terms.map((s) => <div key={s.title}><h5>{s.title}</h5>{s.clauses.map(([n, c]) => <div className="cl" key={n}><b>{n}</b><span>{c}</span></div>)}</div>)}
          {special.length > 0 && <div><h5>{terms.length + 1}. SPECIAL TERMS{cat ? `: ${cat.toUpperCase()}` : ""}</h5>{special.map((c, i) => { const m = c.match(/^(\d+)\.\s+(.*)$/); return <div className="cl" key={i}><b>{terms.length + 1}.{m ? m[1] : i + 1}</b><span>{m ? m[2] : c}</span></div>; })}</div>}</div></>}
        {txt(x.remarks) && <><h3>REMARKS</h3><div style={{ padding: "6px 2px", whiteSpace: "pre-line" }}>{txt(x.remarks)}</div></>}
        <section className="cpo-ack"><h4>VENDOR ACKNOWLEDGEMENT</h4>
          <div>Acknowledge this PO on the EarthLabs vendor portal or by reply email within 48 hours. Starting supply also means you accept it. This is a computer-generated purchase order and needs no signature.</div>
          <div className="ln"><div>Acknowledged on (date)</div><div>Name and designation</div></div></section>
      </div>
      <footer className="cpo-foot"><span>{txt(co.legal_name)}{co.cin ? `  |  CIN ${co.cin}` : ""}{co.gstin ? `  |  GSTIN ${co.gstin}` : ""}</span><span>{number}</span></footer>
    </article>
  );
}
