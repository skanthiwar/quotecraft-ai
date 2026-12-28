import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signUp: { email: async () => ({}) } } }));

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");

async function load(email?: string) {
  vi.resetModules();
  if (email === undefined) vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", "");
  else vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", email);
  const [privacy, terms, contact] = await Promise.all([import("./(legal)/privacy/page"), import("./(legal)/terms/page"), import("./(legal)/contact/page")]);
  return { privacy: privacy.default, terms: terms.default, contact: contact.default, privacyMeta: privacy.metadata, termsMeta: terms.metadata, contactMeta: contact.metadata };
}

describe("privacy policy, terms and contact pages", () => {
  beforeEach(() => vi.unstubAllEnvs());
  afterEach(() => vi.unstubAllEnvs());

  it("the privacy policy says what is collected, who else handles it, and how to export or delete", async () => {
    const t = text(renderToStaticMarkup(createElement((await load()).privacy)));
    for (const part of [
      "Privacy policy", "Last updated: 28 December 2026", "Swapnil Kanthiwar", "individual in India",
      "one-way scrambled value", "GSTIN", "IP address and browser details", "does not say who opened it",
      "Google’s Gemini", "do not put confidential or sensitive details", "never produced by AI",
      "Vercel", "Neon", "Resend", "Razorpay", "outside India",
      "one essential cookie", "do not use advertising or tracking cookies", "We do not sell your data",
      "Settings → Your data", "Digital Personal Data Protection Act, 2023", "Grievance contact", "under 18",
    ]) expect(t).toContain(part);
  });

  it("the terms say what the product is not, and what happens after the free period", async () => {
    const t = text(renderToStaticMarkup(createElement((await load()).terms)));
    for (const part of [
      "Terms of use", "at least 18", "beta product", "not tax, accounting or legal advice", "does not do e-invoicing",
      "AI-written text is a draft", "not a guaranteed legal electronic signature", "We do not handle or see it",
      "free for an introductory period", "email you first", "never charged without you choosing to subscribe", "always export your data",
      "as is", "laws of India",
    ]) expect(t).toContain(part);
  });

  it("the contact page gives a real way to reach a person, and never invents an address", async () => {
    const none = renderToStaticMarkup(createElement((await load()).contact));
    expect(none).toContain("being set up");
    expect(none).not.toContain("mailto:");
    const set = renderToStaticMarkup(createElement((await load("help@studio.example")).contact));
    expect(set).toContain('href="mailto:help@studio.example"');
    expect(set).not.toContain("being set up");
    // The same address is used as the grievance contact on the privacy policy.
    expect(renderToStaticMarkup(createElement((await load("help@studio.example")).privacy))).toContain("mailto:help@studio.example");
  });

  it("every page has its own title and description", async () => {
    const m = await load();
    expect(m.privacyMeta.title).toBe("Privacy policy · QuoteCraft AI");
    expect(m.termsMeta.title).toBe("Terms of use · QuoteCraft AI");
    expect(m.contactMeta.title).toBe("Contact · QuoteCraft AI");
    for (const d of [m.privacyMeta.description, m.termsMeta.description, m.contactMeta.description]) expect(d.length).toBeGreaterThan(30);
  });

  it("the footer links to all three, and says who runs the site", async () => {
    const { SiteFooter } = await import("@/components/legal/site-footer");
    const html = renderToStaticMarkup(createElement(SiteFooter));
    for (const href of ['href="/privacy"', 'href="/terms"', 'href="/contact"']) expect(html).toContain(href);
    expect(text(html)).toContain("run by Swapnil Kanthiwar");
  });

  it("the sign-up form links to the terms and privacy policy", async () => {
    const { SignUpForm } = await import("@/components/auth/sign-up-form");
    const html = renderToStaticMarkup(createElement(SignUpForm));
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    expect(text(html)).toContain("By creating an account you agree to the");
  });

  it("the three pages are open to everyone: the sign-in guard does not cover them", async () => {
    const { config } = await import("@/proxy");
    for (const path of ["/privacy", "/terms", "/contact", "/"]) {
      const covered = config.matcher.some((m) => path === m.replace("/:path*", "") || path.startsWith(m.replace("/:path*", "") + "/"));
      expect(covered, path).toBe(false);
    }
  });

  it("the home page has the data section and the pricing note", async () => {
    const Home = (await import("./page")).default;
    const t = text(renderToStaticMarkup(createElement(Home)));
    for (const part of ["Your clients' details stay yours".replace("'", "’"), "Download everything we hold", "We do not sell your data", "Free for an introductory period, then a subscription", "Privacy policy", "Terms of use", "Contact"]) expect(t).toContain(part);
    expect(t).not.toContain("Free during the private beta");
  });
});
