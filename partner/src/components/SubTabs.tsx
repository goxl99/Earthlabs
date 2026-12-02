"use client";
/** Tab bar that moves between screens which the walkthrough shows as tabs of one page (Products & Pricing, Procurement).
 *  Plain links, not the client router: the router's hash-only moves do not fire "hashchange", and tabs then stay stale until a refresh. */
const BASE = (process.env.NEXT_PUBLIC_BASE ?? "").replace(/\/$/, "");
export default function SubTabs({ items, current }: { items: { href: string; label: string }[]; current: string }) {
  return <div className="tabs" role="tablist">{items.map((t) => <a key={t.href} href={BASE + t.href} role="tab" aria-selected={t.href === current} className="tabbtn">{t.label}</a>)}</div>;
}
