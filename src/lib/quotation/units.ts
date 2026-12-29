/**
 * Units of measure for a line item: the 43 unit quantity codes (UQC) that GST returns accept, so a line's unit can go straight into
 * Table 12 of GSTR-1. Optional on every line. The CODE is what is saved and printed (as on any Indian invoice, "2 NOS", "5 KGS");
 * the longer name is only for the dropdown. Services (HSN codes starting 99) report "NA" in GSTR-1 whatever is chosen here.
 */
export const UNITS = [
  ["NOS", "Numbers"], ["PCS", "Pieces"], ["UNT", "Units"], ["SET", "Sets"], ["PAC", "Packs"], ["PRS", "Pairs"], ["DOZ", "Dozens"],
  ["BOX", "Boxes"], ["CTN", "Cartons"], ["BAG", "Bags"], ["BTL", "Bottles"], ["CAN", "Cans"], ["BDL", "Bundles"], ["ROL", "Rolls"], ["TUB", "Tubes"], ["TBS", "Tablets"],
  ["KGS", "Kilograms"], ["GMS", "Grams"], ["QTL", "Quintals"], ["TON", "Tonnes"], ["MTS", "Metric tons"], ["GRS", "Gross"],
  ["LTR", "Litres"], ["MLT", "Millilitres"], ["KLR", "Kilolitres"],
  ["MTR", "Metres"], ["CMS", "Centimetres"], ["KME", "Kilometres"], ["YDS", "Yards"],
  ["SQM", "Square metres"], ["SQF", "Square feet"], ["SQY", "Square yards"], ["CBM", "Cubic metres"], ["CCM", "Cubic centimetres"],
  ["BAL", "Bales"], ["BKL", "Buckles"], ["BOU", "Billions of units"], ["DRM", "Drums"], ["GGK", "Great gross"], ["TGM", "Ten grams"], ["THD", "Thousands"], ["UGS", "US gallons"], ["OTH", "Others"],
] as const satisfies readonly (readonly [string, string])[];

export type UnitCode = (typeof UNITS)[number][0];
const CODES = new Set<string>(UNITS.map(([code]) => code));

export const isUnitCode = (v: string): v is UnitCode => CODES.has(v);
