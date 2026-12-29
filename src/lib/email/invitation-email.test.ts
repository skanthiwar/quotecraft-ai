import { afterEach, describe, expect, it, vi } from "vitest";
import { invitationEmail, C } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/send-email";

const o = { to: "guest@example.com", workspaceName: "Arista Digital", inviterName: "Swapnil K", roleLabel: "Accountant", url: "https://quotecraft-ai-ten.vercel.app/join/AbC_123-xyz", days: 7 };
const m = invitationEmail(o);

describe("the invitation email, part by part", () => {
  it("subject, to, preheader", () => {
    expect(m.to).toBe("guest@example.com");
    expect(m.subject).toBe("Swapnil K invited you to Arista Digital on QuoteCraft AI");
    expect(m.html).toContain("You have been invited as Accountant. The link works for 7 days.");
    expect(m.html).toContain("<title>Swapnil K invited you to Arista Digital on QuoteCraft AI</title>");
  });
  it("heading, both paragraphs, button, fallback link, notes, footer all present in html", () => {
    for (const s of ["You have been invited", "Swapnil K invited you to join Arista Digital on QuoteCraft AI as Accountant.", "sign in or create an account with this same email address, and accept.", "Accept the invitation", "Button not working? Copy and paste this link into your browser:", "This link works for 7 days and can be used once.", "If you were not expecting this invitation, you can ignore this email. Nothing happens unless you accept.", "QuoteCraft AI · Proposals and quotations, made fast."]) expect(m.html, s).toContain(s);
  });
  it("the link appears exactly twice in html (button + fallback), both exact", () => {
    const hrefs = [...m.html.matchAll(/href="([^"]*)"/g)].map((x) => x[1]);
    expect(hrefs).toEqual([o.url, o.url]);
    expect(m.html.split(o.url).length - 1).toBe(3); // 2 hrefs + visible text
  });
  it("plain text has everything, no html, link on its own line", () => {
    expect(m.text).not.toMatch(/<[a-z]/i);
    expect(m.text.split("\n")).toContain(o.url);
    expect(m.text).toContain("Accept the invitation:");
    expect(m.text).toContain("as Accountant.");
    expect(m.text).toContain("7 days");
    expect(m.text.trim().endsWith("QuoteCraft AI")).toBe(true);
  });
  it("brand colours only, no images/scripts, mobile css, light-only", () => {
    expect(m.html).not.toMatch(/<script|<img|<link|javascript:|\son\w+="/i);
    const hex = new Set([...m.html.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((x) => x[0].toUpperCase()));
    const allowed = new Set([...Object.values(C).map((c) => c.toUpperCase()), "#FFFFFF", "#C7D2FE", "#1E1B4B", "#312E81", "#FEE2E2"]);
    expect([...hex].filter((h) => !allowed.has(h))).toEqual([]);
    expect(m.html).toContain('width="600"'); expect(m.html).toContain("max-width:480px");
    expect(m.html).toContain('<meta name="color-scheme" content="light">');
    expect(m.html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(m.html).toContain('<html lang="en">');
  });
  it("tags are balanced", () => {
    for (const t of ["table", "tr", "td", "div", "p", "a", "h1", "body", "html", "head"]) {
      const open = (m.html.match(new RegExp(`<${t}[\\s>]`, "g")) ?? []).length, close = (m.html.match(new RegExp(`</${t}>`, "g")) ?? []).length;
      expect(open, t).toBe(close);
    }
  });
  it("hostile names are escaped; subject has no line breaks; url with & is escaped in attrs", () => {
    const e = invitationEmail({ ...o, workspaceName: `A"><script>alert(1)</script>`, inviterName: `Eve\r\nBcc: x@y.com`, url: "https://x.test/join/a?b=1&c=2" });
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("b=1&amp;c=2");
    expect(e.subject).not.toMatch(/[\r\n]/);
  });
  it("unicode and very long names do not break it", () => {
    const e = invitationEmail({ ...o, workspaceName: "अरिस्ता डिजिटल ₹", inviterName: "Ñandú ".repeat(40) });
    expect(e.html).toContain("अरिस्ता डिजिटल ₹");
    expect(e.subject.length).toBeLessThan(400);
  });
});

describe("sendEmail talks to Resend correctly", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it("posts the right request to Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_TESTKEY"); vi.stubEnv("EMAIL_FROM", "QuoteCraft <no-reply@example.com>");
    const f = vi.fn().mockResolvedValue({ ok: true }); vi.stubGlobal("fetch", f);
    await sendEmail(m);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer re_TESTKEY");
    expect(init.headers["Content-Type"]).toBe("application/json");
    const b = JSON.parse(init.body);
    expect(b).toEqual({ from: "QuoteCraft <no-reply@example.com>", to: m.to, subject: m.subject, html: m.html, text: m.text });
    expect(init.body).not.toContain("re_TESTKEY");
  });
  it("an unverified-domain rejection throws with the reason, never the key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_TESTKEY"); vi.stubEnv("EMAIL_FROM", "x@y.com");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => '{"message":"The domain is not verified"}' }));
    await expect(sendEmail(m)).rejects.toThrow(/HTTP 403.*not verified/);
    await sendEmail(m).catch((e) => expect(String(e.message)).not.toContain("re_TESTKEY"));
  });
  it("a network failure rejects", async () => {
    vi.stubEnv("RESEND_API_KEY", "k"); vi.stubEnv("EMAIL_FROM", "x@y.com");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(sendEmail(m)).rejects.toThrow("network down");
  });
  it("production without config throws; development prints and sends nothing", async () => {
    vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", "");
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    vi.stubEnv("NODE_ENV", "production");
    await expect(sendEmail(m)).rejects.toThrow(/not configured/);
    vi.stubEnv("NODE_ENV", "development");
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail(m);
    expect(spy.mock.calls.join("\n")).toContain(o.url);
    spy.mockRestore();
    expect(f).not.toHaveBeenCalled();
  });
});
