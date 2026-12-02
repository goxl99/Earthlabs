"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { qrSvg, verifyUrl } from "@/lib/qr";
import { aOrAn, agreementName } from "@/lib/status";

type V = { valid: boolean; partner_id: string; partner_name: string; type_name: string; district: string; state: string | null; address: string | null; issued_at: string; cert_no: string; company: string; company_address: string; valid_till: string };
const longDate = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
/** Printable EarthLabs dealership certificate. Opened from the e-mail link or the Agreements page; "Print" saves it as a PDF. */
export default function Certificate() {
  const [v, setV] = useState<V | null | undefined>(undefined); const [qr, setQr] = useState(""); const [code, setCode] = useState("");
  useEffect(() => {
    const c = new URLSearchParams(location.search).get("code") ?? ""; setCode(c);
    if (!c) { setV(null); return; }
    supabase.rpc("verify_certificate", { c }).then(async ({ data }) => {
      const r = ((data as V[] | null) ?? [])[0] ?? null; setV(r);
      if (r) setQr(await qrSvg(verifyUrl(location.origin, location.pathname.replace(/\/certificate\/?$/, ""), c)));
    });
  }, []);
  if (v === undefined) return <main style={{ padding: 40 }}>Loading…</main>;
  if (!v || !v.valid) return <main style={{ padding: 40, fontFamily: "system-ui" }}><h1>Certificate not available</h1><p>{v ? "This certificate has been revoked, has expired, or the partner is not active." : "No certificate was found for this link."}</p><p><a href="../verify/">Verify a certificate</a></p></main>;
  const kind = v.type_name.replace(/^Authori[sz]ed\s+/i, "");
  return (<>
    <style>{`
      @page { size: A4 landscape; margin: 0 }
      body { background: #e9eeee }
      .cert-wrap { display: flex; flex-direction: column; align-items: center; padding: 18px }
      .cert { width: 297mm; height: 210mm; background: #fffdf7; box-sizing: border-box; padding: 9mm; position: relative; font-family: Georgia, 'Times New Roman', serif; color: #1c2b2b; box-shadow: 0 4px 24px rgba(0,0,0,.18) }
      .cert .o { height: 100%; border: 2.2mm solid #13595a; padding: 2mm; box-sizing: border-box }
      .cert .i { height: 100%; border: .5mm solid #b8923a; box-sizing: border-box; padding: 5mm 12mm 6mm; display: flex; flex-direction: column; align-items: center; text-align: center; position: relative }
      .cert img.logo { height: 19mm; margin-top: 0 }
      .cert .co { letter-spacing: .28em; font-size: 4.1mm; color: #13595a; margin-top: 2mm; font-weight: 700; font-family: system-ui, sans-serif }
      .cert h1 { font-size: 10.5mm; margin: 3mm 0 .5mm; color: #13595a; letter-spacing: .06em; font-weight: 700 }
      .cert .sub { font-size: 4.2mm; color: #b8923a; letter-spacing: .3em; font-family: system-ui, sans-serif; margin-bottom: 2.5mm }
      .cert .nm { font-size: 9.5mm; font-weight: 700; margin: 1.5mm 0; border-bottom: .4mm solid #b8923a; padding: 0 12mm 1.5mm }
      .cert p { margin: 1.2mm 0; font-size: 4.2mm; line-height: 1.45 }
      .cert .fine { font-family: system-ui, sans-serif; font-size: 2.9mm; color: #55625f; margin: 2.5mm 0 3mm; max-width: 200mm }
      .cert .meta { display: flex; gap: 9mm; margin-top: 3.5mm; padding: 2.6mm 7mm; white-space: nowrap; border-top: .3mm solid #d8c79a; border-bottom: .3mm solid #d8c79a; font-family: system-ui, sans-serif; font-size: 3.7mm }
      .cert .meta b { display: block; font-size: 4mm; color: #13595a; margin-top: .6mm }
      .cert .bot { margin-top: auto; width: 100%; display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; gap: 8mm; font-family: system-ui, sans-serif; font-size: 3.4mm }
      .cert .sig { width: 64mm; text-align: center; justify-self: start } .cert .sig .ln { height: 10mm; border-bottom: .3mm solid #1c2b2b } .cert .sig b { display: block; margin-top: 1.4mm; font-size: 3.6mm } .cert .sig span { color: #55625f; font-size: 3.1mm }
      .cert .seal { width: 25mm; height: 25mm; border-radius: 50%; border: .6mm solid #b8923a; outline: .3mm solid #b8923a; outline-offset: -2mm; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #13595a; font-size: 2.3mm; letter-spacing: .1em; font-weight: 700; line-height: 1.4; text-align: center; background: #fffaf0 }
      .cert .seal i { font-style: normal; font-size: 5mm; color: #b8923a; letter-spacing: 0 }
      .cert .qr { width: 22mm; text-align: center; justify-self: end } .cert .qr svg { width: 22mm; height: 22mm; display: block } .cert .qr span { display: block; font-size: 2.8mm; color: #55625f; margin-top: 1mm }
      .cert .scope { font-family: system-ui, sans-serif; font-size: 3.5mm; color: #1c2b2b; margin-top: 2mm }
      .cbar { margin: 0 0 14px; display: flex; gap: 10px; font-family: system-ui, sans-serif }
      .cbar button, .cbar a { background: #13595a !important; color: #fff !important; border: 0; border-radius: 6px; padding: 9px 16px; font-size: 14px; line-height: 1.2; height: auto; text-decoration: none; cursor: pointer; display: inline-block }
      @media print { body { background: #fff } .cert-wrap { padding: 0 } .cert { box-shadow: none } .cbar { display: none } }
    `}</style>
    <div className="cert-wrap">
      <div className="cbar"><button onClick={() => window.print()}>Print / save as PDF</button><a href={`../verify/?code=${encodeURIComponent(code)}`}>Verification page</a></div>
      <div className="cert"><div className="o"><div className="i">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src="../logo.png" alt="EarthLabs" />
        <div className="co">{(v.company || "EarthLabs Innovative Products Pvt. Ltd.").toUpperCase()}</div>
        <h1>Certificate of Authorisation</h1>
        <div className="sub">AUTHORISED {kind.toUpperCase()}</div>
        <p>This is to certify that</p>
        <div className="nm">{v.partner_name}</div>
        <p>is appointed as {aOrAn(v.type_name)} <b>{v.type_name}</b> of {v.company || "EarthLabs Innovative Products Pvt. Ltd."} for <b>{v.district}{v.state ? `, ${v.state}` : ""}</b>,<br />to sell EarthLabs herbal and eco-conscious hand wash and cleaning products, under the terms of the signed <b>{agreementName(v.type_name)}</b>.</p>
        <div className="meta"><div>Partner ID<b>{v.partner_id}</b></div><div>Certificate No.<b>{v.cert_no}</b></div><div>Territory<b>{v.district}{v.state ? `, ${v.state}` : ""}</b></div><div>Date of issue<b>{longDate(v.issued_at)}</b></div><div>Valid till<b>{longDate(v.valid_till)}</b></div></div>
        <p className="fine">This certificate is valid only while the {agreementName(v.type_name)} is in force and the partner is active. It does not give exclusive rights unless the Agreement says so. Check it any time on the verification page.</p>
        <div className="bot">
          <div className="sig"><div className="ln" /><b>Authorised Signatory</b><span>for {v.company || "EarthLabs Innovative Products Pvt. Ltd."}</span></div>
          <div className="seal"><i>✦</i>EARTHLABS<br />AUTHORISED<br />PARTNER</div>
          <div className="qr"><div dangerouslySetInnerHTML={{ __html: qr }} /><span>Scan to verify</span></div>
        </div>
      </div></div></div>
      <p style={{ fontFamily: "system-ui", fontSize: 12, color: "#55625f" }}>Scan the QR code or visit the verification page to confirm this certificate is genuine.</p>
    </div></>);
}
