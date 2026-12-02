"use client";
import { useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg } from "@/components/ui";
import { waLink } from "@/lib/outreach";
import { askConfirm, notify } from "@/lib/dialog";

type A = { partner_id: string; name: string; type_code: string; district: string; phone: string; distributor_id: string | null };
const TEMPLATES: { label: string; text: string }[] = [
  { label: "Scheme announcement", text: "Hello, a new EarthLabs scheme is live this month. Please check Offers & credit in your partner portal for the details." },
  { label: "New product", text: "Hello, EarthLabs has added a new product to the catalogue. You can order it from your partner portal today." },
  { label: "Payment reminder", text: "Hello, this is a reminder that a payment is due. Please check Invoices & ledger in your partner portal." },
  { label: "Stock notice", text: "Hello, please check your stock and place your next order in good time so that your shelves do not run out." },
];
/** WhatsApp actions: pick an audience, write or choose a message, queue it for sending, or open the chats one by one. */
function Inner({ role }: { role: string }) {
  const [type, setType] = useState(""); const [district, setDistrict] = useState(""); const [dist, setDist] = useState(""); const [msg, setMsg] = useState(TEMPLATES[0].text);
  const [list, setList] = useState<A[] | null>(null); const [err, setErr] = useState("");
  const aud = () => ({ types: type ? [type] : [], districts: district.trim() ? [district.trim()] : [], distributor: dist.trim() });
  async function preview() { setErr(""); const { data, error } = await supabase.rpc("whatsapp_audience", { aud: aud() }); if (error) setErr(error.message); else setList((data as A[]) ?? []); }
  async function send() {
    if (!list || list.length === 0) return; if (!(await askConfirm("Queue WhatsApp message", `Queue this message for ${list.length} partners?`))) return;
    const { data, error } = await supabase.rpc("whatsapp_broadcast", { aud: aud(), body_: msg }); if (error) setErr(error.message); else notify("Queued", `${data} messages queued.`);
  }
  const canSend = ["super_admin", "sales", "distributor"].includes(role);
  return (<><h1>WhatsApp actions</h1><p className="sub">{role === "distributor" ? "Message your own dealers." : "Message partners in your territory."} Messages go out only to active partners with a mobile number.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="card"><div className="row">
      {role !== "distributor" && <label>Partner type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="DLR">Dealers</option><option value="DST">Distributors</option></select></label>}
      <label>District<input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="any" /></label>
      {role !== "distributor" && <label>Distributor ID<input value={dist} onChange={(e) => setDist(e.target.value)} placeholder="any, e.g. ELP-DST-0001" /></label>}</div>
      <label>Message<textarea value={msg} onChange={(e) => setMsg(e.target.value)} rows={4} maxLength={900} /></label>
      <div className="row">{TEMPLATES.map((t) => <button key={t.label} className="btn" onClick={() => setMsg(t.text)}>{t.label}</button>)}</div>
      <div className="row"><button className="btn pri" onClick={preview}>Show who will receive it</button>{canSend && list && list.length > 0 && <button className="btn" onClick={send}>Queue for sending ({list.length})</button>}</div></div>
    {list && <div className="card"><table><thead><tr><th>Partner</th><th>District</th><th>Phone</th><th>Open chat</th></tr></thead><tbody>
      {list.map((a) => { const l = waLink(a.phone, msg); return <tr key={a.partner_id}><td>{a.name}<div className="mini">{a.partner_id}</div></td><td>{a.district}</td><td>{a.phone}</td><td>{l ? <a href={l} target="_blank" rel="noopener noreferrer">WhatsApp</a> : "Not a mobile number"}</td></tr>; })}
      {list.length === 0 && <tr><td colSpan={4}>Nobody matches.</td></tr>}</tbody></table>
      <p className="mini">If sending is not switched on yet, use the WhatsApp links to open each chat yourself.</p></div>}</>);
}
export default function Page() { return <Shell page="broadcast">{(p) => (["super_admin", "sales", "accounts", "warehouse", "distributor"].includes(p.role) ? <Inner role={p.role} /> : <Msg>This screen is not available for your role.</Msg>)}</Shell>; }
