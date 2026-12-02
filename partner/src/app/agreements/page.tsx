"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg, when } from "@/components/ui";
import { parseFieldMap, templateFileOk, safeName, fillDocx, mouValues, MOU_FIELD_HELP, type MouField } from "@/lib/mou";
import { MouBuilder } from "@/components/MouBuilder";
import type { Role } from "@/lib/roles";
import { agreementStage, STAGES } from "@/lib/agreementStage";
import { ExistingAgreements, TemplateList } from "@/components/AgreementViews";

type A = { id: string; partner_id: string; status: string; sent_at: string | null; signed_at: string | null; template_id: string | null };
type T = { id: string; name: string; version: number; type_code: string | null; active: boolean; storage_path: string; field_map: Record<string, MouField> };
type Cert = { code: string; partner_id: string; issued_at: string; revoked: boolean };
const CO: Record<string, string> = { legal_name: "Company legal name", cin: "CIN", gstin: "GSTIN", address: "Registered address", signatory_name: "EarthLabs signatory name", signatory_designation: "Signatory designation", signatory_email: "Signatory e-mail (signs on Leegality)", signatory_phone: "Signatory mobile (optional)" };
function Inner({ role }: { role: Role }) {
  const isSuper = role === "super_admin"; const canPrepare = isSuper || role === "sales"; const staff = ["super_admin", "sales", "accounts", "warehouse"].includes(role);
  const [ag, setAg] = useState<A[]>([]); const [tp, setTp] = useState<T[]>([]); const [certs, setCerts] = useState<Cert[]>([]); const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  const [pst, setPst] = useState<Record<string, string>>({}); const [pinfo, setPinfo] = useState<Record<string, { name: string; type_code: string }>>({});
  const [open, setOpen] = useState<string | null>(null); const [co, setCo] = useState<Record<string, string>>({}); const [pid, setPid] = useState(""); const [tpl, setTpl] = useState(""); const [name, setName] = useState(""); const [file, setFile] = useState<File | null>(null); const [fileKey, setFileKey] = useState(0); const [busyUp, setBusyUp] = useState(false); const [type, setType] = useState(""); const [map, setMap] = useState("{{PARTNER_NAME}} = partner_name\n{{PARTNER_ID}} = partner_id");
  const say = (m: string, b = false) => { setMsg(m); setBad(b); };
  async function load() {
    const rows = ((await supabase.from("agreements").select("id,partner_id,status,sent_at,signed_at,template_id").order("created_at", { ascending: false }).limit(50)).data as A[]) ?? [];
    setAg(rows);
    const ids = [...new Set(rows.map((r) => r.partner_id))];
    if (ids.length) { const { data } = await supabase.from("partners").select("id,status,name,type_code").in("id", ids); const L = (data as { id: string; status: string; name: string; type_code: string }[]) ?? []; setPst(Object.fromEntries(L.map((p) => [p.id, p.status]))); setPinfo(Object.fromEntries(L.map((p) => [p.id, { name: p.name, type_code: p.type_code }]))); }
    setCerts(((await supabase.from("certificates").select("code,partner_id,issued_at,revoked").order("issued_at", { ascending: false }).limit(50)).data as Cert[]) ?? []);
    if (staff) { const m: Record<string, string> = {}; ((await supabase.from("company_profile").select("key,value")).data as { key: string; value: string }[] | null)?.forEach((r) => { m[r.key] = r.value; }); setCo(m); }
    if (staff) setTp(((await supabase.from("mou_templates").select("id,name,version,type_code,active,storage_path,field_map").order("created_at", { ascending: false }).limit(50)).data as T[]) ?? []);
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function upload() {
    const f = file; if (!f) return say("Choose a template file first (.docx, .pdf or .odt)", true);
    const e = templateFileOk(f.name, f.size); if (e) return say(e, true);
    const p = parseFieldMap(map); if (p.error) return say(p.error, true); if (name.trim().length < 3) return say("Give the template a name (at least 3 letters)", true);
    if (Object.keys(p.map).length === 0) return say("Add at least one placeholder in the field mapping", true);
    setBusyUp(true);
    const path = `_templates/${Date.now()}-${safeName(f.name)}`;
    const up = await supabase.storage.from("agreements").upload(path, f); if (up.error) { setBusyUp(false); return say(up.error.message, true); }
    const { error } = await supabase.from("mou_templates").insert({ name: name.trim(), storage_path: path, field_map: p.map, type_code: type || null });
    setBusyUp(false); say(error ? error.message : `Template "${name.trim()}" saved. It now appears in the list above.`, !!error);
    if (!error) { setName(""); setFile(null); setFileKey((k) => k + 1); }
    load();
  }
  async function saveCo() { for (const k of Object.keys(CO)) { const { error } = await supabase.rpc("set_company_profile", { k, v: (co[k] ?? "").trim() }); if (error) return say(error.message, true); } say("Company details saved"); load(); }
  async function rpc(fn: string, args: Record<string, unknown>, ok: string) { const { error } = await supabase.rpc(fn, args); say(error ? error.message : ok, !!error); load(); }
  async function sign(a: A, f: File | undefined) {
    if (!f) return; const path = `${a.partner_id}/signed-${Date.now()}-${safeName(f.name)}`;
    const up = await supabase.storage.from("agreements").upload(path, f); if (up.error) return say(up.error.message, true);
    rpc("record_signed_agreement", { aid: a.id, path }, "Signed copy stored. Open the Dealer Agreement and approve it to activate the partner.");
  }
  async function esign(a: A, f: File | undefined) {
    if (!f) return; if (!f.name.toLowerCase().endsWith(".pdf")) return say("E-sign needs the final agreement as a PDF", true);
    if (f.size > 15_000_000) return say("The PDF is over 15 MB", true);
    const path = `${a.partner_id}/${a.id}-for-esign.pdf`;
    const up = await supabase.storage.from("agreements").upload(path, f, { upsert: true }); if (up.error) return say(up.error.message, true);
    say("Sending to Leegality…");
    const { data, error } = await supabase.functions.invoke("esign-send", { body: { agreement_id: a.id, pdf_path: path } });
    say(error || data?.error ? (data?.error ?? error?.message ?? "Failed") : "Sent through Leegality. The partner receives the signing link; the signed copy comes back automatically; then approve it to activate the partner.", !!(error || data?.error)); load();
  }
  const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  async function filledMou(a: A) {
    const t = tp.find((x) => x.id === a.template_id); if (!t) return say("Template not found", true);
    if (!t.storage_path.toLowerCase().endsWith(".docx")) return say("Only .docx templates can be filled automatically. Download the template and fill it by hand.", true);
    const { data: p } = await supabase.from("partners").select("id,name,contact_name,district,state,gstin,type_code").eq("id", a.partner_id).single();
    const { data: ty } = await supabase.from("partner_types").select("name").eq("code", (p as { type_code: string } | null)?.type_code ?? "").single();
    const { data: file, error } = await supabase.storage.from("agreements").download(t.storage_path);
    if (error || !file || !p) return say(error?.message ?? "Could not load the template", true);
    try {
      const out = fillDocx(new Uint8Array(await file.arrayBuffer()), t.field_map, mouValues({ ...(p as { id: string; name: string; district: string; state: string }), contact_name: (p as { contact_name?: string }).contact_name, gstin: (p as { gstin?: string }).gstin, type_name: (ty as { name: string } | null)?.name ?? "" }));
      const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
      const el = document.createElement("a"); el.href = url; el.download = `Dealer-Agreement-${a.partner_id}.docx`; el.click(); URL.revokeObjectURL(url);
      say(`Dealer Agreement prepared with ${out.replaced} field(s) filled. Check it before sending.`);
    } catch (e) { say((e as Error).message, true); }
  }
  return (<><h1>Agreements & certificates</h1><p className="sub">After EarthLabs approves a partner, the Dealer or Distributor Agreement is drafted from the verified details and approved terms. Management reviews it, both sides sign digitally, EarthLabs approves the signed copy, and the certificate is issued.</p>{msg && <Msg kind={bad ? "bad" : "ok"}>{msg}</Msg>}
    {canPrepare && <><h2>Prepare an agreement</h2><div className="card"><p>Enter the Partner ID to open its Dealer or Distributor Agreement (the wording follows the partner type): edit the numbers and fields, generate the PDF, then sign on Leegality or by hand. (Applications in “Agreement pending” open the same screen.)</p><input placeholder="Partner ID, e.g. ELP-DLR-0001" value={pid} onChange={(e) => setPid(e.target.value)} /> <button className="btn" disabled={!pid.trim()} onClick={() => setOpen(pid.trim())}>Open agreement</button>{open === pid.trim() && open && <MouBuilder partnerId={open} canAct={canPrepare} onActivated={load} />}</div></>}
    {staff && <ExistingAgreements refresh={ag.length} say={say} />}
    <h2>Agreements in progress</h2><div className="card"><p className="mini" style={{ marginTop: 0 }}>Agreements that are being prepared, sent, signed or waiting for approval. Once a partner is active, the agreement moves to “Existing partner agreements” above.</p><div className="tw"><table className="t"><thead><tr><th>Partner</th><th>Status</th><th>Sent</th><th>Signed</th><th></th></tr></thead><tbody>{ag.filter((a) => !(a.status === "Signed" && pst[a.partner_id] === "Active")).map((a) => <tr key={a.id}><td><b>{pinfo[a.partner_id]?.name ?? a.partner_id}</b><div className="mini">{a.partner_id}{pinfo[a.partner_id] ? ` · ${pinfo[a.partner_id].type_code === "DST" ? "Distributor" : pinfo[a.partner_id].type_code === "DLR" ? "Dealer" : pinfo[a.partner_id].type_code}` : ""}</div></td><td>{(() => { const g = agreementStage(a, pst[a.partner_id] ?? null, certs.some((c) => c.partner_id === a.partner_id && !c.revoked)); return g.index < 0 ? <b>Void</b> : <div aria-label={`Stage: ${g.stage}`} style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>{STAGES.map((n, i) => <span key={n} className="mini" style={{ padding: "2px 6px", borderRadius: 10, background: i <= g.index ? "#2e7d32" : "#e3e8ec", color: i <= g.index ? "#fff" : "#555", fontWeight: i === g.index ? 700 : 400 }}>{n}</span>)}</div>; })()}</td><td>{when(a.sent_at)}</td><td>{when(a.signed_at)}</td>
      <td><div className="acts">{canPrepare && <button className="btn out sm" onClick={() => { setPid(a.partner_id); setOpen(a.partner_id); window.scrollTo(0, 0); }}>Open agreement</button>}{canPrepare && a.status === "Draft" && a.template_id && <button className="btn sm" onClick={() => rpc("send_agreement", { aid: a.id }, "Sent to partner")}>Send for signing</button>}{staff && a.template_id && a.status !== "Signed" && <button className="btn sm" onClick={() => filledMou(a)}>Download filled agreement</button>}{canPrepare && a.status !== "Signed" && <label className="btn out sm" style={{ cursor: "pointer" }}>Send for e-sign (PDF)<input type="file" accept=".pdf" hidden onChange={(e) => esign(a, e.target.files?.[0])} /></label>}{isSuper && a.status === "Sent" && <label className="btn out sm" style={{ cursor: "pointer" }}>Upload signed copy<input type="file" accept=".pdf,.jpg,.png" hidden onChange={(e) => sign(a, e.target.files?.[0])} /></label>}</div></td></tr>)}{ag.length === 0 && <tr><td colSpan={5}>No agreements yet.</td></tr>}</tbody></table></div></div>
    <h2>Certificates</h2><div className="card"><div className="tw"><table className="t"><thead><tr><th>Partner</th><th>Certificate no.</th><th>Issued</th><th>Open</th></tr></thead><tbody>{certs.map((c) => <tr key={c.code}><td><b>{pinfo[c.partner_id]?.name ?? c.partner_id}</b><div className="mini">{c.partner_id}</div></td><td>{c.code}</td><td>{when(c.issued_at)}</td><td>{c.revoked ? <span className="mini">Revoked</span> : <div className="acts"><a className="btn out sm" href={`../certificate/?code=${c.code}`} target="_blank" rel="noopener">Certificate (print / PDF)</a><a className="btn out sm" href={`../verify/?code=${c.code}`}>Public page</a></div>}</td></tr>)}{certs.length === 0 && <tr><td colSpan={4}>No certificates yet.</td></tr>}</tbody></table></div></div>
    {staff && <><h2>Company details</h2><div className="card"><p style={{ fontSize: 13 }}>Used in the Dealer Agreement, on the certificate, and as the second signer on Leegality.</p><div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10 }}>{Object.entries(CO).map(([k, l]) => <label key={k} style={{ fontSize: 13 }}>{l}<input style={{ width: "100%" }} disabled={!isSuper} value={co[k] ?? ""} onChange={(e) => setCo({ ...co, [k]: e.target.value })} /></label>)}</div>{isSuper && <p><button className="btn" onClick={saveCo}>Save company details</button></p>}</div>
    <h2>Dealer Agreement templates</h2><div className="card"><p className="mini" style={{ marginTop: 0 }}>View any template, download it, or retire one you no longer want used. To change the wording, upload the corrected file below as a new template and retire the old one.</p><TemplateList tp={tp} isSuper={isSuper} reload={load} say={say} />
      {isSuper && <><h3>Upload your own agreement template</h3>
        <div className="note" style={{ fontSize: 13 }}><b>How it works</b>
          <ol style={{ margin: "6px 0 6px 18px", padding: 0 }}>
            <li>Write your agreement in Word and type a placeholder wherever a partner detail should appear, for example <code>{"{{PARTNER_NAME}}"}</code>. Use the same spelling in the file and in the mapping below.</li>
            <li>In <b>Field mapping</b>, list each placeholder once as <code>{"{{PLACEHOLDER}}"} = field</code>, using one of the fields in the table.</li>
            <li>Name the template, choose who it applies to, pick the file and press <b>Upload template</b>. It then appears in the list above and can be used when you open a partner&apos;s Dealer Agreement.</li></ol>
          <details><summary style={{ cursor: "pointer", fontWeight: 700 }}>Fields you can use</summary>
            <div className="tw"><table className="t"><thead><tr><th>Field</th><th>What it fills in</th></tr></thead><tbody>{MOU_FIELD_HELP.map(([f, d]) => <tr key={f}><td><code>{f}</code></td><td>{d}</td></tr>)}</tbody></table></div></details>
          <p className="mini" style={{ marginBottom: 0 }}>Only Word (.docx) templates are filled in automatically. PDF and ODT files are stored as they are and must be filled by hand. Maximum file size 5 MB. Only a Super Admin can add templates.</p></div>
        <p style={{ marginBottom: 4 }}><b>Template name</b></p><input placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} />
        <p style={{ marginBottom: 4 }}><b>Applies to</b></p><select value={type} onChange={(e) => setType(e.target.value)}><option value="">All partner types</option><option value="DLR">Dealer</option><option value="DST">Distributor</option></select>
        <p style={{ marginBottom: 4 }}><b>Field mapping</b> <span className="mini">(one per line: placeholder in your file = partner field)</span></p><textarea rows={4} style={{ width: "100%" }} value={map} onChange={(e) => setMap(e.target.value)} />
        <p style={{ marginBottom: 4 }}><b>Template file</b></p><p><input key={fileKey} type="file" accept=".docx,.pdf,.odt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></p>
        <p><button className="btn" disabled={busyUp || !file || name.trim().length < 3} onClick={upload}>{busyUp ? "Uploading…" : "Upload template"}</button>{file && <span className="mini"> &nbsp;{file.name}</span>}</p></>}</div></>}</>);
}
export default function Page() { return <Shell page="agreements">{(u) => <Inner role={u.role} />}</Shell>; }
