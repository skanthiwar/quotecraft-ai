/** GST state codes: the first two digits of every GSTIN. */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory", "99": "Centre Jurisdiction",
};

export const stateCodeOf = (gstin: string | null | undefined): string | null =>
  gstin && /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : null;

export const stateName = (code: string) => GST_STATES[code] ?? `state code ${code}`;

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const STATE_BY_NAME = new Map<string, string>([
  ...Object.entries(GST_STATES).map(([code, name]) => [norm(name), code] as const),
  ["orissa", "21"], ["pondicherry", "34"], ["jammu and kashmir", "01"], ["dadra and nagar haveli", "26"], ["daman and diu", "26"], ["andaman and nicobar", "35"], ["nct of delhi", "07"], ["new delhi", "07"],
]);

/** A saved state, typed as a name ("Maharashtra", "Delhi") or with its code ("27", "27 Maharashtra"), as a two-digit state code. Null when it cannot be told. */
export function stateCodeFromText(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const lead = /^(\d{2})\b/.exec(t);
  if (lead && GST_STATES[lead[1]]) return lead[1];
  return STATE_BY_NAME.get(norm(t)) ?? null;
}

/** The official spelling of a state typed any way we can read ("maharastra" is not readable; "maharashtra", "27", "Orissa" are), or null. */
export function canonicalState(text: string | null | undefined): string | null {
  const code = stateCodeFromText(text);
  return code ? GST_STATES[code] : null;
}

/** The states for a drop-down, in alphabetical order. */
export const STATE_OPTIONS: readonly { code: string; name: string }[] = Object.entries(GST_STATES)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * A GSTIN starts with the state it is registered in. When both a GSTIN and a state are filled in and they disagree, a plain
 * sentence to show next to the state (a prompt to check, never a block: a business can have a good reason). Null when fine or unknown.
 */
export function gstinStateWarning(gstin: string | null | undefined, state: string | null | undefined): string | null {
  const fromGstin = stateCodeOf((gstin ?? "").trim().toUpperCase());
  const chosen = stateCodeFromText(state);
  if (!fromGstin || !GST_STATES[fromGstin] || !chosen || chosen === fromGstin) return null;
  return `Your GSTIN starts with ${fromGstin} (${GST_STATES[fromGstin]}), but the state is ${GST_STATES[chosen]}. Please check both.`;
}
