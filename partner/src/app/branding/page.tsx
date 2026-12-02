"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg } from "@/components/ui";
import type { Brand } from "@/lib/tradeDoc";

const MAX = 300 * 1024;
/** Logo and billing details. Every document the system makes for this issuer uses them; the layout never changes. */
function Inner({ role, partnerId }: { role: string; partnerId?: string | null }) {
  const [oid, setOid] = useState(""); const [b, setB] = useState<Brand>({ bank: {} }); const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  useEffect(() => {
    (async () => {
      let id = role === "super_admin" ? "COMPANY" : partnerId ?? "";
      if (role === "vendor") { const { data } = await supabase.from("profiles").select("vendor_id").eq("id", (await supabase.auth.getUser()).data.user?.id ?? "").single(); id = (data as { vendor_id?: string } | null)?.vendor_id ?? ""; }
      setOid(id); if (!id) return;
      const { data, error } = await supabase.rpc("get_branding", { oid: id }); if (error) { setBad(true); setMsg(error.message); } else setB({ bank: {}, ...(data as Brand) });
    })();
  }, [role, partnerId]);
  const f = (k: keyof Brand) => ({ value: (b[k] as string) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setB({ ...b, [k]: e.target.value }) });
  const bk = (k: "account_name" | "bank" | "account_no" | "ifsc") => ({ value: b.bank?.[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setB({ ...b, bank: { ...b.bank, [k]: e.target.value } }) });
  const pick = (file?: File) => {
    if (!file) return; if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) { setBad(true); setMsg("Use a PNG, JPG, SVG or WebP logo."); return; }
    if (file.size > MAX) { setBad(true); setMsg("Logo must be under 300 KB."); return; }
    const r = new FileReader(); r.onload = () => { setB({ ...b, logo: String(r.result) }); setMsg(""); }; r.readAsDataURL(file);
  };
  const save = async () => {
    const { error } = await supabase.rpc("set_branding", { oid, b }); setBad(!!error); setMsg(error ? error.message : "Saved. New documents use this logo and these details.");
  };
  if (!oid) return <div className="card">Your account is not linked to a partner or vendor yet.</div>;
  return (<><h1>Logo, colour &amp; bank details</h1><p className="mini">Purchase orders, invoices and challans are made in this layout, in your logo and brand colour. Dealers and distributors each use their own.</p>
    {msg && <Msg kind={bad ? "bad" : "ok"}>{msg}</Msg>}
    <div className="card"><div className="grid">
      <div><label>Logo (PNG, JPG, SVG or WebP, under 300 KB)</label><input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={(e) => pick(e.target.files?.[0])} />{b.logo && <p><img className="brand-logo" src={b.logo} alt="Logo preview" /></p>}</div>
      <div><label>Brand colour</label><p style={{ margin: "0 0 8px" }}><input type="color" aria-label="Brand colour" value={b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : "#1d5c5a"} onChange={(e) => setB({ ...b, color: e.target.value })} style={{ width: 64, height: 36, padding: 2 }} /> <input aria-label="Brand colour code" style={{ width: 110 }} value={b.color ?? ""} placeholder="#1D5C5A" onChange={(e) => setB({ ...b, color: e.target.value })} /></p>
        <div style={{ border: "1px solid #ddd", borderRadius: 8, overflow: "hidden", maxWidth: 260 }}><div style={{ height: 8, background: b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : "#1d5c5a" }} /><div style={{ padding: 10, fontSize: 12 }}>{b.logo ? <img src={b.logo} alt="" style={{ maxHeight: 40 }} /> : <b>{b.legal_name || "Your business"}</b>}<div style={{ marginTop: 6, color: b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : "#1d5c5a", fontSize: 18 }}>Purchase Order</div></div></div></div>
      <div><label>Legal name</label><input {...f("legal_name")} /><label>Address</label><input {...f("address")} /><label>State</label><input {...f("state")} /><label>State code</label><input {...f("state_code")} placeholder="24" /></div>
      <div><label>GSTIN</label><input {...f("gstin")} /><label>PAN</label><input {...f("pan")} /><label>Email</label><input {...f("email")} /></div>
      <div><label>Bank account name</label><input {...bk("account_name")} /><label>Bank</label><input {...bk("bank")} /><label>Account number</label><input {...bk("account_no")} /><label>IFSC</label><input {...bk("ifsc")} /></div>
    </div><p><button className="btn pri" onClick={save}>Save</button></p></div></>);
}
export default function Page() { return <Shell page="branding">{(p) => <Inner role={p.role} partnerId={p.partner_id} />}</Shell>; }
