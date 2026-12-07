import{a as sb,e as esc,f as $,g as $$,i as dfmt,m as hasRole,o as toast,p as run,q as modal,s as table,t as stat}from"./chunk-RFCTVU6U.js";
import"./chunk-QHDNOTBI.js";

const INR = n => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
const R = n => "₹" + INR(n);
const today = () => new Date().toISOString().slice(0, 10);
const MODES = [["bank", "Bank transfer (NEFT / RTGS / IMPS)"], ["upi", "UPI"], ["cheque", "Cheque"], ["cash", "Cash"]];
const ST = { due: ["warn", "Due for payment"], pending_review: ["", "Waiting for EPDMS approval"], paid: ["good", "Paid"], rejected: ["bad", "Rejected"], cancelled: ["bad", "Cancelled"] };
let FILTER = "due";

/** Vendor payables: advance and balance payments requested from EPDMS, paid here. Paying sends the UTR back to EPDMS, which tells the vendor. */
export async function vpayPage(el) {
  if (!hasRole("admin")) { el.innerHTML = '<p class="muted">Vendor payables is for admin only.</p>'; return; }
  el.innerHTML = '<p class="muted">Loading…</p>';
  const { data, error } = await sb.from("vendor_payables").select("*").order("created_at", { ascending: false });
  if (error) { el.innerHTML = `<p class="dev">Could not load: ${esc(error.message)}</p>`; return; }
  const all = data || [];
  const sum = f => all.filter(f).reduce((a, x) => a + Number(x.amount || 0), 0);
  const nDue = all.filter(x => x.status === "due").length;
  const tabs = [["due", "To pay"], ["paid", "Paid"], ["all", "All"]];
  const rows = FILTER === "all" ? all : all.filter(x => FILTER === "due" ? ["due", "pending_review"].includes(x.status) : x.status === FILTER);
  el.innerHTML = `<div class="stats">${stat("To pay now", R(sum(x => x.status === "due")), nDue + " payment" + (nDue === 1 ? "" : "s"), nDue ? "warn" : "")}${stat("Paid to vendors", R(sum(x => x.status === "paid")), all.filter(x => x.status === "paid").length + " payments", "good")}</div>
    <div class="notice">Payments follow the terms on each purchase order: the <b>advance</b> is due once the vendor acknowledges the PO, and the <b>balance</b> is due after delivery, against the vendor invoice and QA/QC acceptance. After you pay, the UTR goes to EPDMS and the vendor is told automatically.</div>
    <div class="tabs wrapt">${tabs.map(([k, t]) => `<button class="tab ${k === FILTER ? "on" : ""}" data-k="${k}">${t}</button>`).join("")}</div>
    ${table([
      { h: "PO", html: x => `<b>${esc(x.po_no || "–")}</b>` },
      { h: "Vendor", html: x => `${esc(x.supplier)}<div class="muted small">${esc(x.vendor_ref || "")}</div>` },
      { h: "Payment", html: x => x.kind === "advance" ? "Advance" : `Balance<div class="muted small">Invoice ${esc(x.invoice_no || "")}</div>` },
      { h: "Amount", html: x => `<b>${R(x.amount)}</b>` },
      { h: "Status", html: x => { const [c, t] = ST[x.status] || ["", x.status]; return `<span class="badge ${c}">${esc(t)}</span>${x.status === "paid" ? `<div class="muted small">UTR ${esc(x.utr || "")} · ${dfmt(x.paid_on)}</div>${x.epdms_synced ? '<div class="muted small">Updated in EPDMS, vendor informed</div>' : `<div class="muted small">Sending to EPDMS…${x.last_error ? " " + esc(x.last_error) : ""}</div>`}` : x.request_note ? `<div class="muted small">${esc(x.request_note)}</div>` : ""}`; } },
      { h: "", html: x => x.status === "due" ? `<button class="btn pay" data-id="${esc(x.id)}">Pay</button>` : "" },
    ], rows, { empty: FILTER === "paid" ? "No vendor payments made yet." : "Nothing to pay. Payments appear here when EPDMS sends a purchase order advance or an accepted vendor invoice." })}`;
  $$(".tab", el).forEach(b => b.onclick = () => { FILTER = b.dataset.k; vpayPage(el); });
  $$(".pay", el).forEach(b => b.onclick = () => {
    const x = all.find(r => r.id === b.dataset.id); if (!x) return;
    modal("Pay vendor", `<form id="vpf" class="form-grid">
      <div class="notice full"><b>${esc(x.supplier)}</b> · PO ${esc(x.po_no || "")} · ${x.kind === "advance" ? "Advance" : "Balance against invoice " + esc(x.invoice_no || "")}</div>
      <label>Amount paid (₹)<input type="number" step="0.01" min="${x.amount}" name="amount" required value="${x.amount}"></label>
      <label>Date paid<input type="date" name="paid_on" required value="${today()}"></label>
      <label>Mode<select name="mode">${MODES.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select></label>
      <label>UTR / payment reference<input name="utr" required minlength="6" placeholder="Bank reference number"></label>
      <label class="full">Note<input name="note"></label>
      <p class="muted small full">Pay the vendor from your bank first, then enter the reference here. This cannot be undone.</p>
      <div class="full row end"><button class="btn" id="vps">Mark as paid</button></div></form>`, {
      onMount: (m, close) => {
        $("#vpf", m).onsubmit = async e => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.target));
          $("#vps", m).disabled = true;
          const r = await run(sb.rpc("pay_vendor_payable", { p_id: x.id, p_utr: f.utr, p_amount: Number(f.amount), p_paid_on: f.paid_on, p_mode: f.mode, p_note: f.note || null }), "Payment recorded. EPDMS and the vendor will be updated.");
          $("#vps", m).disabled = false;
          if (r) { close(); vpayPage(el); }
        };
      },
    });
  });
}
