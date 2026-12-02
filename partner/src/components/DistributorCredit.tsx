"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Kpi, Msg } from "@/components/ui";
import { inr } from "@/lib/orders";
import type { ReactNode } from "react";

type Pos = { distributor_id: string; enabled: boolean; blocked: boolean; approval: string | null; limit: number; days: number; outstanding: number; overdue: number; available: number; utilisation_pct: number };

/** What a dealer who buys through a distributor sees: the distributor alone decides credit. */
export default function DistributorCredit({ pid, offers }: { pid: string; offers?: ReactNode }) {
  const [pos, setPos] = useState<Pos | null>(null); const [terms, setTerms] = useState<string | null>(null); const [err, setErr] = useState("");
  useEffect(() => {
    supabase.rpc("dealer_credit_position", { dealer: pid }).then(({ data, error }) => { if (error) setErr(error.message); else setPos(data as Pos); });
    supabase.from("dealer_credit").select("special_terms").eq("dealer_id", pid).limit(1).then(({ data }) => setTerms(((data as { special_terms: string | null }[] | null) ?? [])[0]?.special_terms ?? null));
  }, [pid]);
  const status = !pos ? "…" : pos.blocked ? "Credit paused" : pos.approval === "Pending" ? "Waiting for approval" : pos.enabled ? "Credit open" : "No credit";
  return (<>
    <h1>Offers &amp; credit</h1>
    <p className="sub">Offers from EarthLabs and from your distributor ({pos?.distributor_id ?? "…"}) show here. EarthLabs offers are applied automatically at checkout when your order qualifies. Your distributor alone decides whether to give you credit, how much, and for how many days.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    {offers}
    <h2 style={{ marginTop: 18 }}>Credit from your distributor</h2>
    <div className="kpis"><Kpi label="Credit status" value={status} />{pos?.enabled && !pos.blocked ? <><Kpi label="Credit limit" value={inr(pos.limit)} /><Kpi label="Credit days" value={pos.days} /><Kpi label="Available" value={inr(pos.available)} /></> : null}<Kpi label="Outstanding" value={pos ? inr(pos.outstanding) : "…"} />{pos && pos.overdue > 0 ? <Kpi label="Overdue" value={inr(pos.overdue)} /> : null}</div>
    <div className="card" style={{ marginTop: 14 }}>
      {pos && !pos.enabled && !pos.blocked && <p>Your distributor has not opened credit for you. Pay as agreed with your distributor, usually before or at delivery.</p>}
      {pos?.approval === "Pending" && <p>Your distributor has asked for a credit limit that needs EarthLabs approval. It will open once approved.</p>}
      {pos?.blocked && <p>Your distributor has paused credit for now. Please clear what is pending and speak to your distributor.</p>}
      {pos?.enabled && !pos.blocked && <p>You can buy on credit up to <b>{inr(pos.limit)}</b>, payable within <b>{pos.days} days</b> of the invoice.</p>}
      {terms && <p className="mini">Special terms from your distributor: {terms}</p>}
      <p className="mini">Ask your distributor if you want a higher limit or longer credit.</p>
    </div>
  </>);
}
