/** Weekly stock reports are kept per product: a 5 ML sachet and a 250 ML bottle are never added together. */
export type StockRow = { sku: string; week_start: string; sold_units: number; on_hand_units: number };
/** Latest week's rows as one line per product: "250 ML bottles: sold 10, in stock 90". */
export function latestByProduct<T extends StockRow>(rows: T[], names: Record<string, string>): { sku: string; name: string; sold: number; hand: number }[] {
  const w = rows.reduce<string | null>((m, r) => (m === null || r.week_start > m ? r.week_start : m), null);
  return rows.filter((r) => r.week_start === w).map((r) => ({ sku: r.sku, name: names[r.sku] || r.sku, sold: r.sold_units, hand: r.on_hand_units })).sort((a, b) => a.name.localeCompare(b.name));
}
/** Units sold per product over the latest `weeks` weeks. */
export function soldByProduct<T extends StockRow>(rows: T[], names: Record<string, string>, weeks = 4): { sku: string; name: string; sold: number }[] {
  const ws = [...new Set(rows.map((r) => r.week_start))].sort().reverse().slice(0, weeks);
  const m = new Map<string, number>(); rows.filter((r) => ws.includes(r.week_start)).forEach((r) => m.set(r.sku, (m.get(r.sku) ?? 0) + r.sold_units));
  return [...m].map(([sku, sold]) => ({ sku, name: names[sku] || sku, sold })).sort((a, b) => a.name.localeCompare(b.name));
}
