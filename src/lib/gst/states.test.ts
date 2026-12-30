import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StateSelect } from "@/components/ui/state-select";
import { gstinCheckChar } from "@/lib/business/gstin";
import { profileSchema } from "@/lib/business/validation";
import { clientSchema } from "@/lib/clients/validation";
import { stateField } from "./state-field";
import { GST_STATES, STATE_OPTIONS, canonicalState, gstinStateWarning, stateCodeFromText } from "./states";

const gstin = (state: string) => {
  const body = `${state}AAPFU0939F1Z`;
  return body + gstinCheckChar(body);
};
const profile = { businessName: "Sample Studio", gstin: "", address: "", city: "", state: "", pincode: "", email: "", phone: "", website: "", paymentDetails: "", upiId: "", defaultTerms: "" };
const client = { name: "Sample Retail", email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "", currency: "" };

describe("reading a state", () => {
  it("understands names, codes, old names and spacing, in any case", () => {
    expect(stateCodeFromText("maharashtra")).toBe("27");
    expect(stateCodeFromText("27")).toBe("27");
    expect(stateCodeFromText("27 Maharashtra")).toBe("27");
    expect(stateCodeFromText("  KARNATAKA ")).toBe("29");
    expect(stateCodeFromText("Orissa")).toBe("21");
    expect(stateCodeFromText("jammu and kashmir")).toBe("01");
    expect(canonicalState("orissa")).toBe("Odisha");
    expect(canonicalState("Jammu & Kashmir")).toBe("Jammu & Kashmir");
  });
  it("does not guess at typos", () => {
    for (const t of ["Maharastra", "Mumbai", "Atlantis", "99999", "", "  ", null, undefined]) expect(canonicalState(t as never), String(t)).toBeNull();
  });
});

describe("the drop-down list", () => {
  it("has every GST state once, sorted by name", () => {
    expect(STATE_OPTIONS).toHaveLength(Object.keys(GST_STATES).length);
    const names = STATE_OPTIONS.map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Maharashtra");
    expect(names).toContain("Delhi");
  });
});

describe("GSTIN and state agreeing", () => {
  it("is quiet when they agree, or when either is missing", () => {
    expect(gstinStateWarning(gstin("27"), "Maharashtra")).toBeNull();
    expect(gstinStateWarning(gstin("27"), "27")).toBeNull();
    expect(gstinStateWarning("", "Maharashtra")).toBeNull();
    expect(gstinStateWarning(gstin("27"), "")).toBeNull();
    expect(gstinStateWarning(gstin("27"), "Atlantis")).toBeNull(); // the state field has its own message for this
    expect(gstinStateWarning("not a gstin", "Maharashtra")).toBeNull();
  });
  it("says what to check when they disagree", () => {
    expect(gstinStateWarning(gstin("27"), "Karnataka")).toBe("Your GSTIN starts with 27 (Maharashtra), but the state is Karnataka. Please check both.");
    expect(gstinStateWarning(gstin("27").toLowerCase(), "Karnataka")).toMatch(/starts with 27/);
  });
});

describe("saving a state", () => {
  it("blank stays blank; readable spellings are saved in the official form", () => {
    expect(stateField.parse("")).toBeNull();
    expect(stateField.parse("  ")).toBeNull();
    expect(stateField.parse("maharashtra")).toBe("Maharashtra");
    expect(stateField.parse("27")).toBe("Maharashtra");
    expect(stateField.parse("Orissa")).toBe("Odisha");
  });
  it("a state we cannot read is refused with a plain message (business and client)", () => {
    for (const schema of [profileSchema, clientSchema]) {
      const base = schema === profileSchema ? profile : client;
      const bad = schema.safeParse({ ...base, state: "Maharastra" });
      expect(bad.success).toBe(false);
      if (!bad.success) expect(bad.error.issues.map((i) => i.message)).toContain("Choose a state from the list.");
      const ok = schema.safeParse({ ...base, state: "karnataka" });
      expect(ok.success).toBe(true);
      if (ok.success) expect((ok.data as { state: string | null }).state).toBe("Karnataka");
      const none = schema.safeParse({ ...base, state: "" });
      expect(none.success && (none.data as { state: string | null }).state).toBeNull();
    }
  });
  it("too long is still refused", () => {
    expect(stateField.safeParse("x".repeat(81)).success).toBe(false);
  });
});

describe("the state drop-down", () => {
  const render = (value: string, extra: Partial<Parameters<typeof StateSelect>[0]> = {}) => renderToStaticMarkup(createElement(StateSelect, { value, onChange: () => {}, ...extra }));
  it("lists the states and selects the saved one (in its official spelling)", () => {
    const h = render("orissa");
    expect(h).toContain("Select state");
    expect(h).toContain(">Maharashtra<");
    expect(h).toMatch(/<option value="Odisha" selected/);
  });
  it("a saved value we cannot read stays visible, marked, with a message to choose", () => {
    const h = render("Maharastra");
    expect(h).toContain("Maharastra (not recognised)");
    expect(h).toContain("Choose a state from the list.");
    expect(h).toContain('aria-invalid="true"');
  });
  it("shows the server's error, or the soft GSTIN warning, but not both", () => {
    expect(render("Karnataka", { error: "Nope", warning: "Check" })).toContain("Nope");
    expect(render("Karnataka", { error: "Nope", warning: "Check" })).not.toContain("Check");
    expect(render("Karnataka", { warning: "Check both" })).toContain("Check both");
    expect(render("Karnataka")).not.toContain('role="alert"');
  });
});
