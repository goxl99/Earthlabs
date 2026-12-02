"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg } from "@/components/ui";
import { inr } from "@/lib/orders";
import type { Role } from "@/lib/roles";
import { latestByProduct, soldByProduct } from "@/lib/stockReport";
import { askForm, askConfirm, askReason } from "@/lib/dialog";

type N = { id: string; name: string; type_code: string; district: string; status: string; orders_90d: number; billed_90d: number; last_score: number | null };
type R = { id: string; week_start: string; sku: string; sold_units: number; on_hand_units: number; submitted_at: string };
type P = { id: string; name: string; type_code: string; district: string; parent_id: string | null };

function Own() {
  const [rows, setRows] = useState<N[] | null>(null);
  useEffect(() => { supabase.rpc("my_network").then(({ data }) => setRows((data as N[]) ?? [])); }, []);
  if (!rows) return <p>Loading…</p>;
  return (<><h1>My network</h1><p>The partners linked to you by EarthLabs, and how they bought in the last 90 days. You see activity, not their commercial terms.</p>
    <div className="card"><table><thead><tr><th>Partner</th><th>Type</th><th>District</th><th>Status</th><th>Orders (90 d)</th><th>Billed (90 d)</th><th>Latest score</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}><td><b>{r.name}</b><div className="mini">{r.id}</div></td><td>{r.type_code}</td><td>{r.district}</td><td>{r.status}</td><td>{r.orders_90d}</td><td>{inr(r.billed_90d)}</td><td>{r.last_score ?? "—"}</td></tr>)}
      {rows.length === 0 && <tr><td colSpan={7}>No partners are linked to you yet. EarthLabs links dealers to their distributor.</td></tr>}</tbody></table></div></>);
}

function Staff({ isSuper }: { isSuper: boolean }) {
  const [ps, setPs] = useState<P[]>([]); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [q, setQ] = useState("");
  const load = useCallback(async () => { setPs(((await supabase.from("partners").select("id,name,type_code,district,parent_id").eq("status", "Active").order("name").limit(500)).data as P[]) ?? []); }, []);
  const [nm, setNm] = useState<Record<string, string>>({}); const [dr, setDr] = useState<R[]>([]); const [sr, setSr] = useState<R[]>([]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from("skus").select("sku,name").limit(500).then(({ data }) => setNm(Object.fromEntries(((data ?? []) as { sku: string; name: string }[]).map((k) => [k.sku, k.name]))));
    supabase.from("dealer_stock_reports").select("dealer_id,week_start,sku,sold_units,on_hand_units,submitted_at").order("week_start", { ascending: false }).limit(3000).then(({ data }) => setDr(((data ?? []) as unknown as (R & { dealer_id: string })[]).map((r) => ({ ...r, id: r.dealer_id }))));
    supabase.from("distributor_stock_reports").select("distributor_id,week_start,sku,sold_units,on_hand_units,submitted_at").order("week_start", { ascending: false }).limit(3000).then(({ data }) => setSr(((data ?? []) as unknown as (R & { distributor_id: string })[]).map((r) => ({ ...r, id: r.distributor_id }))));
  }, []);
  const fmt = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const rep = (all: R[], kind: string) => ps.filter((p) => p.type_code === kind).map((p) => { const rows = all.filter((r) => r.id === p.id); const w = rows[0]?.week_start; const cur = rows.filter((r) => r.week_start === w); const ws = [...new Set(rows.map((r) => r.week_start))].slice(0, 4); const late = !rows.length || (Date.now() - new Date(rows[0].submitted_at).getTime()) / 864e5 > 8; return { p, w, prod: latestByProduct(cur, nm), s4: soldByProduct(rows, nm), sold: cur.reduce((n, r) => n + r.sold_units, 0), hand: cur.reduce((n, r) => n + r.on_hand_units, 0), sold4: rows.filter((r) => ws.includes(r.week_start)).reduce((n, r) => n + r.sold_units, 0), at: rows[0]?.submitted_at, late }; });
  const repTable = (title: string, sub: string, list: ReturnType<typeof rep>) => (<><h2>{title}</h2><p className="sub">{sub}</p><div className="card"><table><thead><tr><th>Partner</th><th>Linked to</th><th>Latest week</th><th>By product (sold / in stock)</th><th>Sold, last 4 weeks</th><th>Updated</th></tr></thead><tbody>
    {list.map((x) => <tr key={x.p.id}><td><b>{x.p.name}</b><div className="mini">{x.p.id} · {x.p.district}</div></td><td>{name(x.p.parent_id)}</td><td>{x.w ? fmt(x.w) : "—"}</td><td>{x.prod.length ? x.prod.map((q) => <div key={q.sku}>{q.name}: <b>{q.sold}</b> / {q.hand}</div>) : "—"}</td><td>{x.s4.length ? x.s4.map((q) => <div key={q.sku}>{q.name}: {q.sold}</div>) : "—"}</td><td>{x.at ? fmt(x.at) : "Never"}{x.late && <div className="mini" style={{ color: "#b3261e" }}>Update overdue</div>}</td></tr>)}
    {list.length === 0 && <tr><td colSpan={7}>None yet.</td></tr>}</tbody></table></div></>);
  async function link(pid: string, parent: string | null, why: string | null = null) { const { error } = await supabase.rpc("set_partner_parent", { pid, parent, why }); setMsg({ ok: !error, t: error ? error.message : "Saved" }); load(); }
  async function replaceDistributor() {
    const f = await askForm("Replace a distributor", [{ name: "from", label: "Outgoing distributor Partner ID", required: true }, { name: "to", label: "New distributor Partner ID", required: true }, { name: "why", label: "Reason", required: true }], { ok: "Move all partners", intro: "Every partner linked to the outgoing distributor is moved to the new one. Orders, invoices, payments and past assignments stay exactly as they were." });
    if (!f) return;
    if (!(await askConfirm("Move the whole network?", `All partners of ${f.from.trim()} will be reassigned to ${f.to.trim()}. The old links stay in the history.`, "Move partners", true))) return;
    const { data, error } = await supabase.rpc("reassign_all_partners", { from_parent: f.from.trim(), to_parent: f.to.trim(), why: f.why.trim() });
    setMsg({ ok: !error, t: error ? error.message : `${data} partners reassigned` }); load();
  }
  async function changeType(p: P) {
    const to = p.type_code === "DST" ? "DLR" : "DST"; const nm = to === "DST" ? "Distributor" : "Dealer";
    const f = await askForm(`Change ${p.name} to ${nm}`, [{ name: "why", label: "Reason (kept in the history)", required: true }], { ok: `Change to ${nm}`, intro: `The Partner ID ${p.id} never changes. The agreement and certificate follow the new type: a new ${nm} Agreement is prepared for signing, and the earlier signed one stays on file.` });
    if (!f) return; if (!(await askConfirm(`Change to ${nm}?`, `${p.name} (${p.id}) becomes a ${nm}.`, "Change type"))) return;
    const { error } = await supabase.rpc("change_partner_type", { pid: p.id, new_type: to, why: f.why.trim() }); setMsg({ ok: !error, t: error ? error.message : `${p.name} is now a ${nm}` }); load();
  }
  const name = (id: string | null) => (id ? ps.find((p) => p.id === id)?.name ?? id : "—");
  const shown = ps.filter((p) => !q || (p.name + p.id + p.district).toLowerCase().includes(q.toLowerCase()));
  return (<><h1>Partner network and transfer</h1>{msg && <Msg kind={msg.ok ? "ok" : "bad"}>{msg.t}</Msg>}
    {isSuper && <p><button className="btn out" onClick={replaceDistributor}>Replace a distributor (move whole network)</button></p>}
    <p>A dealer you create orders directly from EarthLabs. To transfer a dealer to a distributor, use Transfer / change link: from then on the dealer orders from that distributor, and those orders are seen only by the dealer and the distributor, not by EarthLabs. The distributor serves them from his stock or buys from EarthLabs for himself. Link each dealer to the distributor that serves it. A distributor then sees its own dealers under “My network”. The parent must be a higher level than the partner.</p>
    <div className="card"><label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="name, ID or district" /></label>
      <table><thead><tr><th>Partner</th><th>Type</th><th>District</th><th>Linked to</th><th></th></tr></thead><tbody>
        {shown.map((p) => <tr key={p.id}><td><b>{p.name}</b><div className="mini">{p.id}</div></td><td>{p.type_code}</td><td>{p.district}</td><td>{name(p.parent_id)}</td>
          <td><button className="btn" onClick={async () => { const f = await askForm("Transfer / change link", [{ name: "pid", label: "Partner ID of the distributor / stockist to link to", value: p.parent_id ?? "", hint: "Leave blank to remove the link" }, { name: "why", label: "Reason (kept in the history)", required: true }], { ok: "Save link" }); if (f) link(p.id, f.pid.trim() || null, f.why.trim()); }}>Transfer / change link</button>{isSuper && (p.type_code === "DLR" || p.type_code === "DST") && <> <button className="btn out" onClick={() => changeType(p)}>{p.type_code === "DST" ? "Make dealer" : "Make distributor"}</button></>}</td></tr>)}
        {shown.length === 0 && <tr><td colSpan={5}>No active partners.</td></tr>}</tbody></table></div>
    {repTable("Distributor stock and sales (weekly)", "Each distributor updates once a week: units sold on to dealers and units held. Quantities only.", rep(sr, "DST"))}
    {repTable("Dealer stock and sales (weekly)", "Each dealer updates once a week to his distributor (or to EarthLabs for direct dealers). Quantities only. Overdue after 8 days.", rep(dr, "DLR"))}</>);
}
export default function Page() { return <Shell page="network">{(p) => ((["super_admin", "sales"] as Role[]).includes(p.role) ? <Staff isSuper={p.role === "super_admin"} /> : <Own />)}</Shell>; }
