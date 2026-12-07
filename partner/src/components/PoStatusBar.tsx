"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Stage = { key: string; label: string; state: "done" | "current" | "pending" | "problem"; at?: string; detail?: string };
const COL = { done: ["#e3f2ea", "#1d6b45", "✓"], current: ["#fff4d6", "#9a6700", "●"], problem: ["#fde4e1", "#b42318", "!"], pending: ["#f1f3f2", "#6b7775", "○"] } as const;
const dt = (v?: string) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "");

/** Where a purchase order stands: released, acknowledged or not, advance, dispatch, receipt, vendor invoice, payment. Accounts can send a payment to Batch from here. */
export default function PoStatusBar({ roId }: { roId: string }) {
  const [st, setSt] = useState<Stage[]>([]);
  const load = useCallback(async () => {
    const a = await supabase.rpc("ro_stages", { rid: roId });
    if (Array.isArray(a.data)) setSt(a.data as Stage[]);
  }, [roId]);
  useEffect(() => { load(); }, [load]);
  if (!st.length) return null;
  return (
    <div className="no-print" style={{ margin: "0 0 14px", maxWidth: 860 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {st.map((s) => { const [bg, fg, ic] = COL[s.state]; return (
          <div key={s.key} title={s.detail ?? ""} style={{ background: bg, color: fg, borderRadius: 8, padding: "6px 10px", fontSize: 12, lineHeight: 1.3, minWidth: 96 }}>
            <b>{ic} {s.label}</b>{(s.at || s.detail) && <div style={{ fontSize: 11, opacity: 0.85 }}>{[dt(s.at), s.detail].filter(Boolean).join(" · ")}</div>}
          </div>); })}
      </div>
    </div>
  );
}
