import { describe, expect, it } from "vitest";
import { escapeHtml, resetPasswordEmail, verificationEmail } from "./templates";

const URL_WITH_QUERY = "https://app.example.com/api/auth/verify-email?token=abc.def&callbackURL=%2Fdashboard";

describe("verificationEmail", () => {
  const m = verificationEmail({ to: "a@example.com", name: "Asha Rao", url: URL_WITH_QUERY });

  it("greets by first name and names the product", () => {
    expect(m.text).toContain("Hi Asha,");
    expect(m.html).toContain("Hi Asha,");
    expect(m.subject).toMatch(/QuoteCraft AI/);
  });

  it("puts the link in the button, the fallback line and the plain-text version", () => {
    const encoded = URL_WITH_QUERY.replace(/&/g, "&amp;");
    // button href + fallback link href + fallback link text
    expect(m.html.split(encoded).length - 1).toBe(3);
    expect(m.text).toContain(URL_WITH_QUERY); // plain text is not HTML-escaped
  });

  it("states the expiry and the ignore-if-not-you note", () => {
    expect(m.text).toMatch(/expires in 1 hour/);
    expect(m.text).toMatch(/ignore this email/);
  });
});

describe("resetPasswordEmail", () => {
  const m = resetPasswordEmail({ to: "a@example.com", name: "Asha", url: "https://x.test/reset?token=t" });

  it("has a reset subject, a clear button and security notes", () => {
    expect(m.subject).toMatch(/reset your .*password/i);
    expect(m.html).toContain("Choose a new password");
    expect(m.text).toMatch(/never forward this email/);
    expect(m.text).toMatch(/can be used only once/);
  });
});

describe("safety", () => {
  it("escapes a malicious display name so it cannot inject HTML", () => {
    const m = verificationEmail({ to: "a@example.com", name: '<img src=x onerror=alert(1)> Evil', url: "https://x.test" });
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("&lt;img");
  });

  it("escapes quotes in the link so it cannot break out of the href attribute", () => {
    const m = verificationEmail({ to: "a@example.com", name: "A", url: 'https://x.test/?a="><script>alert(1)</script>' });
    expect(m.html).not.toContain("<script>");
  });

  it("falls back to 'there' when the name is blank", () => {
    expect(verificationEmail({ to: "a@example.com", name: "  ", url: "https://x.test" }).text).toContain("Hi there,");
  });

  it("escapeHtml handles all five dangerous characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
