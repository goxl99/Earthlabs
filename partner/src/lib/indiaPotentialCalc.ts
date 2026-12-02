import DATA from "./indiaPotential.json";

/** Same planning model as the Territory Explorer and the Gujarat coverage figures. Not a sales forecast. */
export const MODEL = { growth: Math.pow(1.011, 15), elig: 0.8, rural: 0.1, urban: 0.3, ml: 10, perDealer: 50, daysMonth: 25 };
type Row = [number, number]; // Census 2011 population, urban share
const D = DATA as unknown as Record<string, Record<string, Row>>;
const buyers = ([p, u]: Row) => p * MODEL.growth * MODEL.elig * (u * MODEL.urban + (1 - u) * MODEL.rural);
const lpdOf = (r: Row) => (buyers(r) * MODEL.ml) / 1000;
export type Pot = { lpd: number; buyers: number; dealers: number; districts: number };
const sum = (rows: Row[]): Pot => ({ lpd: rows.reduce((a, r) => a + lpdOf(r), 0), buyers: rows.reduce((a, r) => a + buyers(r), 0), dealers: rows.reduce((a, r) => a + Math.ceil(lpdOf(r) / MODEL.perDealer), 0), districts: rows.length });
export const potentialForDistrict = (state: string, district: string): Pot | null => { const r = D[state]?.[district]; return r ? sum([r]) : null; };
export const potentialForState = (state: string): Pot | null => { const s = D[state]; return s ? sum(Object.values(s)) : null; };
export const potentialForIndia = (): Pot => sum(Object.values(D).flatMap((s) => Object.values(s)));
