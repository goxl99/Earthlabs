// Hybrid distribution model helpers (EPDMS 035). Pure functions; the database functions are the real gate.
import { inr } from "@/lib/orders";

export type OrderSource = "direct_dealer" | "distributor_generated";
export const SOURCE_LABEL: Record<OrderSource, string> = { direct_dealer: "Direct dealer order", distributor_generated: "Distributor-generated" };
export const sourceLabel = (s?: string | null) => SOURCE_LABEL[(s as OrderSource) ?? "direct_dealer"] ?? "Direct dealer order";

export type CreditPolicy = { max_limit: number; max_days: number; approval_over: number };
export const DEFAULT_POLICY: CreditPolicy = { max_limit: 500000, max_days: 45, approval_over: 200000 };

/** What happens to a distributor's credit terms for a dealer, mirrors set_dealer_credit(). */
export function creditDecision(limit: number, days: number, p: CreditPolicy = DEFAULT_POLICY): { ok: boolean; needsApproval: boolean; reason?: string } {
  if (limit > p.max_limit) return { ok: false, needsApproval: false, reason: `Credit limit is above the EarthLabs maximum of ${inr(p.max_limit)}` };
  if (days > p.max_days) return { ok: false, needsApproval: false, reason: `Credit period is above the EarthLabs maximum of ${p.max_days} days` };
  return { ok: true, needsApproval: limit > p.approval_over };
}

/** Available credit and utilisation, mirrors dealer_credit_position(). */
export function creditPosition(limit: number, outstanding: number) {
  const available = Math.max(limit - outstanding, 0);
  return { available, utilisationPct: limit > 0 ? Math.round((outstanding / limit) * 1000) / 10 : 0, exceeds: (extra: number) => outstanding + extra > limit };
}

/** Referral link a distributor shares with a dealer. The Partner ID of the distributor is the referral code. */
export const referralLink = (distributorId: string, token?: string, origin = "https://www.earthlabsproducts.com") => `${origin}/partner/register/?type=DLR&ref=${encodeURIComponent(distributorId)}${token ? `&inv=${encodeURIComponent(token)}` : ""}`;
export const inviteFromSearch = (search: string) => (new URLSearchParams(search).get("inv") ?? "").trim();
export const referralFromSearch = (search: string) => (new URLSearchParams(search).get("ref") ?? "").trim().toUpperCase();

export type Rel = { partner_id: string; parent_id: string; started_on: string; ended_on: string | null };
/** Which distributor was responsible on a date (same rule as relationship_at()). */
export function parentOn(rels: Rel[], pid: string, day: string): string | null {
  const hit = rels.filter((r) => r.partner_id === pid && r.started_on <= day && (!r.ended_on || r.ended_on >= day)).sort((a, b) => b.started_on.localeCompare(a.started_on))[0];
  return hit?.parent_id ?? null;
}

/** Split a ledger into running balance rows. */
export function runningBalance<T extends { debit: number | string; credit: number | string }>(rows: T[]) {
  let b = 0; return rows.map((r) => { b += Number(r.debit) - Number(r.credit); return { ...r, bal: b }; });
}

// ---- Dealer orders fulfilled from the distributor's own stock ----
export type DealerOrderStatus = "Submitted" | "Accepted" | "Processing" | "Packed" | "Partly Delivered" | "Dispatched" | "Delivered" | "Completed" | "Rejected" | "Cancelled" | "On Hold";
export type DealerOrderAction = "accept" | "reject" | "process" | "pack" | "dispatch" | "hold" | "resume" | "cancel" | "complete";
/** Buttons the distributor sees for a dealer order; mirrors dealer_order_action() and dispatch_dealer_order(). */
export function dealerActions(status: string): DealerOrderAction[] {
  switch (status) {
    case "Submitted": return ["accept", "reject"];
    case "Accepted": return ["process", "pack", "dispatch", "hold", "cancel"];
    case "Processing": return ["pack", "dispatch", "hold", "cancel"];
    case "Packed": return ["dispatch", "hold", "cancel"];
    case "Partly Delivered": return ["dispatch"];
    case "Delivered": return ["complete"];
    case "On Hold": return ["resume", "cancel"];
    default: return [];
  }
}
export const pendingUnits = (ordered: number, dispatched: number) => Math.max(ordered - dispatched, 0);
export const isLowStock = (onHand: number, reorderLevel: number) => reorderLevel > 0 && onHand <= reorderLevel;
/** "SKU1=2, SKU2=5" -> [{sku, cartons}] for a distributor ordering on behalf of a dealer. */
export function parseItems(text: string): { sku: string; cartons: number }[] {
  return text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [sku, n] = x.split("="); return { sku: (sku ?? "").trim(), cartons: Math.floor(Number(n)) }; }).filter((x) => x.sku && x.cartons > 0);
}
/** Suggested purchase quantity to bring stock back to twice the reorder level. */
export const suggestReorder = (onHand: number, reorderLevel: number) => Math.max(reorderLevel * 2 - onHand, 0);
