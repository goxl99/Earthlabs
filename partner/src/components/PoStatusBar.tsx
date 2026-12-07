"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Stage = { key: string; label: string; state: "done" | "current" | "pending" | "problem"; at?: string; detail?: string };
type Inv = { id: string; invoice_no: string; amount: number; status: string };
const COL = { done: ["#e3f2ea", "#1d6b45", "✓"], current: ["#fff4d6", "#9a6700", "●"], problem: ["#fde4e1", "#b42318", "!"], pending: ["#f1f3f2", "#6b7775", "○"] } as const;
const dt = (v?: string) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "");

/** Where a purchase order stands: released, acknowledged or not, advance, dispatch, receipt, vendor invoice, payment. Accounts can send a payment to Batch from here. */
export default function PoStatusBar({ roId }: { roId: string }) {
  const [st, setSt] = useState<Stage[]>([]); const [inv, setInv] = useState<Inv[]>([]); const [staff, setStaff] = useState(false); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [a, b, r] = await Promise.all([supabase.rpc("ro_stages", { rid: roId }), supabase.from("vendor_invoices").select("id,invoice_no,amount,status").eq("ro_id", roId).order("created_at"), supabase.rpc("my_role")]);
    if (Array.isArray(a.data)) setSt(a.data as Stage[]);
    setInv((b.data ?? []) as Inv[]); setStaff(["super_admin", "accounts"].includes(String(r.data ?? "")));
  }, [roId]);
  useEffect(() => { load(); }, [load]);
  const send = async (k: string, ref: string) => {
    setBusy(true); setMsg("");
    const { error } = await supabase.rpc("send_for_payment", { k, ref });
    setMsg(error ? error.message : "Sent to the Batch system for payment. It shows under Batch accounting once it arrives."); setBusy(false); load();
  };
  if (!st.length) return null;
  const adv = st.find((s) => s.key === "advance" && s.label === "Advance due");
  const acceptedInv = inv.filter((i) => i.status === "Accepted");
  return (
    <div className="no-print" style={{ margin: "0 0 14px", maxWidth: 860 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {st.map((s) => { const [bg, fg, ic] = COL[s.state]; return (
          <div key={s.key} title={s.detail ?? ""} style={{ background: bg, color: fg, borderRadius: 8, padding: "6px 10px", fontSize: 12, lineHeight: 1.3, minWidth: 96 }}>
            <b>{ic} {s.label}</b>{(s.at || s.detail) && <div style={{ fontSize: 11, opacity: 0.85 }}>{[dt(s.at), s.detail].filter(Boolean).join(" · ")}</div>}
          </div>); })}
      </div>
      {staff && (adv || acceptedInv.length > 0) && (
        <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5 }}>
          {adv && <button className="btn" disabled={busy} onClick={() => send("advance", roId)}>Send advance ({adv.detail}) to Batch for payment</button>}
          {acceptedInv.map((i) => <button key={i.id} className="btn" disabled={busy} onClick={() => send("invoice", i.id)}>Send invoice {i.invoice_no} (₹{Number(i.amount).toLocaleString("en-IN")}) to Batch for payment</button>)}
        </div>)}
      {msg && <div style={{ marginTop: 6, fontSize: 12.5, color: "#444" }}>{msg}</div>}
    </div>
  );
}
