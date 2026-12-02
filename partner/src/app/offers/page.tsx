"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Badge, Kpi, Msg, when } from "@/components/ui";
import { inr } from "@/lib/orders";
import DistributorCredit from "@/components/DistributorCredit";
import { benefitText, conditions, creditSummary, type MyCredit, type Offer } from "@/lib/offers";

type DOffer = { id: number; title: string; details: string; valid_to: string | null; active: boolean };
function EarthOffers({ offers }: { offers: Offer[] | null }) {
  return (<>
    <h2 style={{ marginTop: 18 }}>Offers open for you</h2>
    {offers === null ? <p className="mini">Loading…</p> : offers.length === 0
      ? <div className="card"><p>No offers are open for you right now. When EarthLabs opens an offer for your business it appears here.</p></div>
      : <div className="grid g2">{offers.map((o) => (
        <div className="card" key={o.id}><div className="row"><h3>{o.name}</h3><div className="sp" /><Badge kind="good">{benefitText(o)}</Badge></div>
          {conditions(o).length > 0 && <ul className="mini">{conditions(o).map((c) => <li key={c}>{c}</li>)}</ul>}
          <p className="mini">Valid until {when(o.valid_to)}</p>
          <Link className="btn pri" href="/orders/#place">Use on an order</Link></div>))}</div>}
  </>);
}
/** Offers the dealer's own distributor has made. */
function DistributorOffers({ pid }: { pid: string }) {
  const [rows, setRows] = useState<DOffer[] | null>(null);
  useEffect(() => { supabase.from("distributor_offers").select("id,title,details,valid_to,active").order("created_at", { ascending: false }).limit(50).then(({ data }) => setRows((data as DOffer[]) ?? [])); }, [pid]);
  return (<>
    <h2 style={{ marginTop: 18 }}>Offers from your distributor</h2>
    {rows === null ? <p className="mini">Loading…</p> : rows.length === 0
      ? <div className="card"><p>Your distributor has not made any offer right now. When he does, it appears here.</p></div>
      : <div className="grid g2">{rows.map((o) => (<div className="card" key={o.id}><h3>{o.title}</h3>{o.details && <p>{o.details}</p>}<p className="mini">{o.valid_to ? `Valid until ${when(o.valid_to)}` : "Open until withdrawn"}</p></div>))}</div>}
  </>);
}
function Inner() {
  const [offers, setOffers] = useState<Offer[] | null>(null); const [credit, setCredit] = useState<MyCredit | null>(null); const [err, setErr] = useState("");
  useEffect(() => {
    supabase.from("schemes").select("id,name,kind,value,buy,get,min_cartons,min_value,first_order_only,valid_to").order("valid_to").limit(100)
      .then(({ data, error }) => { if (error) setErr(error.message); else setOffers((data as Offer[]) ?? []); });
    supabase.rpc("my_credit").then(({ data, error }) => { if (error) setErr(error.message); else setCredit(data as MyCredit); });
  }, []);
  const s = credit ? creditSummary(credit) : null;
  return (<><h1>Offers &amp; credit</h1>
    <p className="sub">Offers EarthLabs has opened for your business are applied automatically at checkout when your order qualifies. Your credit level shows how you pay today and how it can grow.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="kpis"><Kpi label="Current level" value={s ? s.levelName : "…"} note={credit?.score != null ? `Latest score ${credit.score}` : undefined} /></div>
    <EarthOffers offers={offers} />
    <h2 style={{ marginTop: 18 }}>Your credit</h2>
    {credit && s && <div className="card">
      <p>{s.payFirst ? <>You are on <b>pay and carry</b>: payment is made before goods are dispatched. Credit opens one step at a time, based on your payment record and score, and only after EarthLabs management approves it.</> : <>You are on <b>{s.levelName}</b>. Orders can be placed on credit up to your limit.</>}</p>
      {s.next && <p className="mini">Next step: <b>{s.next.n}</b>, which needs a score of {s.next.min} or more{s.scoreGap != null ? (s.scoreGap > 0 ? ` (${s.scoreGap} points to go)` : " (you meet the score)") : ""}.</p>}
      <div className="tw"><table className="t"><thead><tr><th>Level</th><th className="n">Limit</th><th className="n">Credit days</th><th className="n">Minimum score</th></tr></thead>
        <tbody>{credit.ladder.map((l, i) => <tr key={l.n} style={i === credit.level ? { background: "var(--mint)" } : undefined}><td>{i}. {l.n}{i === credit.level && <> <Badge kind="info">You are here</Badge></>}</td><td className="n">{l.limit ? inr(l.limit) : "Pay before dispatch"}</td><td className="n">{l.days || "n/a"}</td><td className="n">{l.min || "n/a"}</td></tr>)}</tbody></table></div></div>}
  </>);
}
function DealerWithDistributor({ pid }: { pid: string }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  useEffect(() => { supabase.from("schemes").select("id,name,kind,value,buy,get,min_cartons,min_value,first_order_only,valid_to").order("valid_to").limit(100).then(({ data }) => setOffers((data as Offer[]) ?? [])); }, []);
  return <DistributorCredit pid={pid} offers={<><EarthOffers offers={offers} /><DistributorOffers pid={pid} /></>} />;
}
function Gate({ role, pid }: { role: string; pid: string | null }) {
  const [ds, setDs] = useState<boolean | null>(role === "dealer" && pid ? null : false);
  useEffect(() => { if (role === "dealer" && pid) supabase.rpc("relationship_at", { pid }).then(({ data }) => setDs(!!data)); }, [role, pid]);
  if (ds === null) return <p>Loading…</p>;
  return ds && pid ? <DealerWithDistributor pid={pid} /> : <Inner />;
}
export default function Page() { return <Shell page="offers">{(p) => (p.role === "dealer" || p.role === "distributor" ? <Gate role={p.role} pid={p.partner_id} /> : <div className="note">Offers &amp; credit is a partner screen. Staff manage offers under Products &amp; pricing and credit under Procurement.</div>)}</Shell>; }
