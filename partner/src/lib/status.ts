/** The database keeps the status value "MOU signed" for old records; people always see "Agreement signed". */
export const statusLabel = (s: string): string => (s === "MOU signed" ? "Agreement signed" : s);
/** "a" or "an" for the word that follows. */
export const aOrAn = (w: string): string => (/^[aeiou]/i.test(w.trim()) ? "an" : "a");
/** The agreement a partner signs, named by what the partner is: Dealer Agreement, Distributor Agreement. */
export function agreementName(typeName: string): string {
  const k = typeName.replace(/^Authori[sz]ed\s+/i, "").trim(); return k ? `${k} Agreement` : "Partner Agreement";
}
