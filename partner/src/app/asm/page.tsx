"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Msg } from "@/components/ui";
import { askForm, notify } from "@/lib/dialog";

type A = { user_id: string; full_name: string; active: boolean; districts: string[] };
/** Super Admin gives each Area Sales Manager their districts. A Sales user with districts sees only those partners, orders, invoices, claims and applications. */
function Inner() {
  const [rows, setRows] = useState<A[]>([]); const [err, setErr] = useState("");
  const load = useCallback(async () => { const { data, error } = await supabase.rpc("asm_assignments"); if (error) setErr(error.message); else setRows((data as A[]) ?? []); }, []);
  useEffect(() => { load(); }, [load]);
  async function edit(a: A) {
    const v = await askForm(`Districts for ${a.full_name}`, [{ name: "d", label: "Districts, separated by commas (empty means no restriction)", type: "text", value: a.districts.join(", ") }]); if (!v) return;
    const list = String(v.d ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const { error } = await supabase.rpc("set_asm_territories", { uid: a.user_id, districts: list }); if (error) setErr(error.message); else { notify("Saved", "Territories updated."); load(); }
  }
  return (<><h1>ASM territories</h1><p className="sub">A Sales user with no district sees every partner, as before. Once districts are set, they see only those.</p>
    {err && <Msg kind="bad">{err}</Msg>}
    <div className="card"><table><thead><tr><th>Sales user</th><th>Status</th><th>Districts</th><th /></tr></thead><tbody>
      {rows.map((a) => <tr key={a.user_id}><td>{a.full_name}</td><td>{a.active ? "Active" : "Inactive"}</td><td>{a.districts.length ? a.districts.join(", ") : "All (no restriction)"}</td><td><button className="btn" onClick={() => edit(a)}>Edit</button></td></tr>)}
      {rows.length === 0 && <tr><td colSpan={4}>No Sales users yet. Create one in Users & Access.</td></tr>}</tbody></table></div></>);
}
export default function Page() { return <Shell page="asm">{(p) => (p.role === "super_admin" ? <Inner /> : <Msg>Only Super Admin assigns territories.</Msg>)}</Shell>; }
