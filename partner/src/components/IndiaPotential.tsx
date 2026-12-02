"use client";
import { potentialForDistrict, potentialForState, potentialForIndia, MODEL } from "@/lib/indiaPotentialCalc";
import { fmtL } from "@/lib/potential";

/** Estimated daily demand for the chosen district, its state and all of India. Gujarat's district card comes from PotentialCard, so here it only adds the state and India lines. */
export default function IndiaPotential({ state, district, districtCard = true }: { state: string; district: string; districtCard?: boolean }) {
  const d = districtCard ? potentialForDistrict(state, district) : null; const s = potentialForState(state); const i = potentialForIndia();
  if (!s) return null;
  return (
    <div className="potential" role="status" aria-live="polite" style={districtCard ? undefined : { marginTop: 10 }}>
      {d && <><div className="pot-head"><span>Potential volume</span><small>{district} · {state}</small></div>
        <div className="pot-main"><b>{fmtL(d.lpd)}</b><span>litres per day</span></div>
        <div className="pot-grid"><div><small>Per month ({MODEL.daysMonth} days)</small><b>{fmtL(d.lpd * MODEL.daysMonth)} L</b></div><div><small>People who can buy</small><b>{fmtL(d.buyers)}</b></div><div><small>Dealers this district can support</small><b>{fmtL(d.dealers)}</b></div></div></>}
      <div className="pot-grid" style={d ? { marginTop: 8 } : undefined}>
        <div><small>{state} total ({s.districts} districts)</small><b>{fmtL(s.lpd)} L/day</b></div>
        <div><small>Dealers {state} can support</small><b>{fmtL(s.dealers)}</b></div>
        <div><small>All India ({i.districts} districts)</small><b>{fmtL(i.lpd)} L/day</b></div>
      </div>
      {d && <p className="pot-note">Indicative planning estimate. Based on Census 2011 population grown to 2026, {Math.round(MODEL.elig * 100)}% eligible, buy rate {Math.round(MODEL.urban * 100)}% urban and {Math.round(MODEL.rural * 100)}% rural, {MODEL.ml} ml per buyer a day, one dealer for about {MODEL.perDealer} litres a day. It is not a sales forecast.</p>}
    </div>
  );
}
