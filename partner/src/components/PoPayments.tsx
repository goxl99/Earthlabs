"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Row = { key: string; label: string; when: string; amount: number; state: string; utr?: string | null; can_send?: boolean; ref?: string | null; invoice_no?: string | null };
type Rel = { label: string; ref?: string | null; detail?: string };
const inr = (n: number) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TONE: Record<string, [string, string]> = {
  Paid: ["#e3f2ea", "#1d6b45"], Due: ["#fff4d6", "#9a6700"], "Sent to Batch": ["#e6eefb", "#1f4e99"],
  "Not due yet": ["#f1f3f2", "#6b7775"], "Not required": ["#f1f3f2", "#6b7775"], Cancelled: ["#fde4e1", "#b42318"], "Invoice rejected": ["#fde4e1", "#b42318"],
};

/** Payments as per the PO terms (advance, then balance) and what this PO is related to. Accounts sends a payment to Batch; Batch pays and the UTR comes back here. */
export default function PoPayments({ roId }: { roId: string }) {
  const [sch, setSch] = useState<Row[]>([]); const [rel, setRel] = useState<Rel[]>([]); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc("po_payments", { rid: roId });
    const d = (data ?? {}) as { schedule?: Row[]; related?: Rel[] };
    setSch(d.schedule ?? []); setRel(d.related ?? []);
  }, [roId]);
  useEffect(() => { load(); }, [load]);
  const send = async (r: Row) => {
    setBusy(true); setMsg("");
    const { error } = await supabase.rpc("send_for_payment", r.key === "advance" ? { k: "advance", ref: roId } : { k: "invoice", ref: String(r.ref) });
    setMsg(error ? error.message : "Sent to Batch for payment. Once Accounts pays it there, the UTR shows here and the vendor is told by email."); setBusy(false); load();
  };
  if (!sch.length) return null;
  const th = { textAlign: "left" as const, padding: "6px 8px", fontSize: 11.5, color: "#555", borderBottom: "1px solid #dfe5e3" };
  const td = { padding: "7px 8px", fontSize: 12.5, borderBottom: "1px solid #eef1f0", verticalAlign: "top" as const };
  return (
    <div className="no-print" style={{ margin: "0 0 14px", maxWidth: 860, display: "grid", gap: 12 }}>
      <div style={{ border: "1px solid #dfe5e3", borderRadius: 10, padding: "10px 12px", background: "#fff" }}>
        <b style={{ fontSize: 13 }}>Payments as per PO terms</b>
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
          <thead><tr><th style={th}>Payment</th><th style={th}>When</th><th style={{ ...th, textAlign: "right" }}>Amount</th><th style={th}>Status</th><th style={th}></th></tr></thead>
          <tbody>{sch.map((r) => { const [bg, fg] = TONE[r.state] ?? ["#f1f3f2", "#444"]; return (
            <tr key={r.key}>
              <td style={td}><b>{r.label}</b>{r.invoice_no ? <div style={{ fontSize: 11, color: "#666" }}>Invoice {r.invoice_no}</div> : null}</td>
              <td style={td}>{r.when}</td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{inr(r.amount)}</td>
              <td style={td}><span style={{ background: bg, color: fg, borderRadius: 6, padding: "2px 8px", fontSize: 11.5, fontWeight: 600 }}>{r.state}</span>{r.utr ? <div style={{ fontSize: 11, color: "#555", marginTop: 3 }}>UTR {r.utr}</div> : null}</td>
              <td style={td}>{r.can_send ? <button className="btn pri" disabled={busy} onClick={() => send(r)}>Send for payment</button> : null}</td>
            </tr>); })}</tbody>
        </table>
        {msg && <div style={{ marginTop: 6, fontSize: 12.5, color: "#444" }}>{msg}</div>}
        <div style={{ marginTop: 6, fontSize: 11.5, color: "#6b7775" }}>Payments are made from the Batch system. When Accounts records a payment there, it updates here and the vendor is notified.</div>
      </div>
      <div style={{ border: "1px solid #dfe5e3", borderRadius: 10, padding: "10px 12px", background: "#fff" }}>
        <b style={{ fontSize: 13 }}>Related to</b>
        <div style={{ marginTop: 6, display: "grid", gridTemplateColumns: "150px 1fr", gap: "4px 10px", fontSize: 12.5 }}>
          {rel.map((x, i) => (<div key={i} style={{ display: "contents" }}><span style={{ color: "#666" }}>{x.label}</span><span><b>{x.ref || "–"}</b>{x.detail ? <span style={{ color: "#555" }}> · {x.detail}</span> : null}</span></div>))}
        </div>
      </div>
    </div>
  );
}
