import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A file that starts with "use client" is sent to the browser. A SERVER component that imports a plain value or function from it
 * does not get that value: it gets a reference, and calling it throws at request time ("Attempted to call x() from the server").
 * The page then shows a loading skeleton and falls back to the browser. Tests that render the pieces directly cannot see this, and a
 * build does not catch it, which is how the New expense and client pages broke. Shared helpers and starting values belong in a plain
 * module under src/lib; only components (and hooks used by other client files) belong in a "use client" file.
 */
type Source = Record<string, string>;

const isComponentName = (n: string) => /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(n);

export function findBoundaryBreaks(files: Source): string[] {
  const clientFiles = Object.keys(files).filter((f) => /^\s*(\/\*[\s\S]*?\*\/\s*)?["']use client["']/.test(files[f]));
  const problems: string[] = [];
  for (const cf of clientFiles) {
    const values: string[] = [];
    for (const m of files[cf].matchAll(/^export (?:async )?(?:function|const|let)\s+([A-Za-z0-9_$]+)/gm)) if (!isComponentName(m[1])) values.push(m[1]);
    if (!values.length) continue;
    const specifier = cf.replace(/^src\//, "@/").replace(/\.tsx?$/, "");
    for (const [f, src] of Object.entries(files)) {
      if (clientFiles.includes(f)) continue; // client files may use each other's helpers
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
        const from = m[2].startsWith(".") ? path.posix.join(path.posix.dirname(f), m[2]).replace(/^(?!src\/)/, "") : m[2];
        const normal = from.replace(/^src\//, "@/");
        if (normal !== specifier) continue;
        for (const name of values) {
          if (new RegExp(`(^|[\\s,])${name.replace(/\$/g, "\\$")}(\\s|,|$)`).test(m[1].replace(/\btype\s+\w+/g, ""))) problems.push(`${f} imports ${name} from the "use client" file ${cf}`);
        }
      }
    }
  }
  return problems;
}

function readSources(): Source {
  const out: Source = {};
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) out[p.replace(/\\/g, "/")] = fs.readFileSync(p, "utf8");
    }
  };
  walk("src");
  return out;
}

describe("server pages never call functions or read values exported from a client file", () => {
  it("finds the kinds of mistake that broke New expense and the client page", () => {
    const files: Source = {
      "src/components/a/form.tsx": `"use client";\nexport const emptyThing = () => ({});\nexport function planToText() {}\nexport const LIMIT = 5;\nexport function Form() { return null; }\nexport type Values = { a: string };`,
      "src/app/page.tsx": `import { Form, emptyThing } from "@/components/a/form";`,
      "src/app/other.tsx": `import { planToText } from "@/components/a/form";`,
      "src/app/third.tsx": `import { LIMIT } from "@/components/a/form";`,
      "src/app/fine.tsx": `import { Form, type Values } from "@/components/a/form";`,
      "src/components/a/other-client.tsx": `"use client";\nimport { emptyThing } from "./form";`,
    };
    const found = findBoundaryBreaks(files);
    expect(found).toHaveLength(3);
    expect(found.join("\n")).toContain("src/app/page.tsx imports emptyThing");
    expect(found.join("\n")).toContain("src/app/other.tsx imports planToText");
    expect(found.join("\n")).toContain("src/app/third.tsx imports LIMIT");
  });
  it("the real source has none", () => {
    expect(findBoundaryBreaks(readSources())).toEqual([]);
  });
});
