import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { C } from "@/lib/email/templates";

const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
const token = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)![1].toLowerCase();

const channel = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (/\.tsx$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

describe("links are copper and readable", () => {
  const surfaces = ["surface", "canvas", "lavender-soft", "lavender", "gold-soft"];
  it("the link colour and its hover colour pass WCAG AA (4.5:1) on every surface a link can sit on", () => {
    for (const fg of ["link", "link-hover"]) {
      for (const bg of surfaces) expect(contrast(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("hovering darkens the link rather than lightening it", () => {
    expect(lum(token("link-hover"))).toBeLessThan(lum(token("link")));
  });
  it("emails use the same link colour as the app", () => {
    expect(C.link.toLowerCase()).toBe(token("link"));
  });
  it("no text link falls back to the charcoal primary colour", () => {
    const offenders: string[] = [];
    for (const f of sourceFiles(path.join(process.cwd(), "src"))) {
      fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (/text-indigo[^"`']*hover:underline|hover:underline[^"`']*text-indigo/.test(line)) offenders.push(`${path.relative(process.cwd(), f)}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
