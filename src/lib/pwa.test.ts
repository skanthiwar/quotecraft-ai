import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import manifest from "@/app/manifest";
import OfflinePage from "@/app/offline/page";
import { GET as iconRoute, generateStaticParams } from "@/app/pwa-icons/[name]/route";
import { InstallCard, installState } from "@/components/settings/install-app";
import { OFFLINE_PATH, PWA_BACKGROUND, PWA_ICONS, PWA_THEME } from "@/lib/pwa";
import nextConfig from "../../next.config";

const root = process.cwd();
const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");

describe("the web app manifest", () => {
  const m = manifest();

  it("names the app and opens the signed-in overview full screen", () => {
    expect(m.name).toBe("QuoteCraft AI");
    expect(m.short_name).toBe("QuoteCraft");
    expect(m.start_url).toBe("/dashboard");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
  });

  it("uses the brand colours from the stylesheet, not new ones", () => {
    expect(PWA_THEME).toBe(/--color-indigo:\s*(#[0-9a-f]{6})/i.exec(css)![1]);
    expect(PWA_BACKGROUND).toBe(/--color-canvas:\s*(#[0-9a-f]{6})/i.exec(css)![1]);
    expect(m.theme_color).toBe(PWA_THEME);
    expect(m.background_color).toBe(PWA_BACKGROUND);
  });

  it("lists a 192 and a 512 icon and a maskable one, each of which is really served", () => {
    const icons = m.icons ?? [];
    const served = new Set(generateStaticParams().map((p) => `/pwa-icons/${p.name}`));
    for (const i of icons) expect(served.has(i.src)).toBe(true);
    expect(icons.map((i) => `${i.sizes}:${i.purpose}`).sort()).toEqual(["192x192:any", "512x512:any", "512x512:maskable"]);
  });

  it("has home-screen shortcuts that point at real app pages", () => {
    const urls = (m.shortcuts ?? []).map((s) => s.url);
    expect(urls).toEqual(["/quotations/new", "/invoices/new", "/clients"]);
    for (const u of urls) expect(fs.existsSync(path.join(root, "src/app/(app)", u.slice(1).replace(/\/new$/, ""), u.endsWith("/new") ? "new/page.tsx" : "page.tsx"))).toBe(true);
  });
});

describe("the generated icons", () => {
  const pngSize = (b: Buffer) => ({ sig: b.subarray(1, 4).toString(), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

  it("are real PNG files of the size the manifest promises", async () => {
    for (const icon of PWA_ICONS) {
      const res = await iconRoute(new Request("http://x/pwa-icons/" + icon.name), { params: Promise.resolve({ name: icon.name }) });
      expect(res.headers.get("content-type")).toBe("image/png");
      const s = pngSize(Buffer.from(await res.arrayBuffer()));
      expect(s).toEqual({ sig: "PNG", w: icon.size, h: icon.size });
    }
  });

  it("answer 404 for any other name", async () => {
    const res = await iconRoute(new Request("http://x/pwa-icons/evil.png"), { params: Promise.resolve({ name: "evil.png" }) });
    expect(res.status).toBe(404);
  });
});

describe("the offline page", () => {
  it("says plainly that nothing can be opened, and that nothing was lost", () => {
    const html = renderToStaticMarkup(createElement(OfflinePage));
    expect(html).toContain("You are offline");
    expect(html).toContain("needs an internet connection");
    expect(html).toContain("Try again");
    expect(html).not.toMatch(/@|₹/); // no personal data and no figures on it
  });
});

describe("the install card", () => {
  it("picks the right message", () => {
    expect(installState({ standalone: true, isIos: true, hasPrompt: true })).toBe("installed");
    expect(installState({ standalone: false, isIos: false, hasPrompt: true })).toBe("can-install");
    expect(installState({ standalone: false, isIos: true, hasPrompt: false })).toBe("ios");
    expect(installState({ standalone: false, isIos: false, hasPrompt: false })).toBe("hidden");
  });

  it("shows nothing when installing is not possible, and never claims offline use", () => {
    expect(renderToStaticMarkup(createElement(InstallCard, { state: "hidden" }))).toBe("");
    for (const state of ["can-install", "ios", "installed"] as const) {
      const html = renderToStaticMarkup(createElement(InstallCard, { state }));
      expect(html).toContain("Use QuoteCraft like an app");
      expect(html).not.toMatch(/works offline|offline mode/i);
    }
    expect(renderToStaticMarkup(createElement(InstallCard, { state: "can-install" }))).toContain("Install app");
    expect(renderToStaticMarkup(createElement(InstallCard, { state: "ios" }))).toContain("Add to Home Screen");
  });
});

describe("the service worker file is served so it can always be replaced", () => {
  it("is sent with no-cache", async () => {
    const rules = await nextConfig.headers!();
    const sw = rules.find((r) => r.source === "/sw.js")!;
    expect(sw.headers.find((h) => h.key === "Cache-Control")?.value).toMatch(/no-store/);
    expect(sw.headers.find((h) => h.key === "Content-Type")?.value).toMatch(/javascript/);
  });
});

// --- the worker itself, run against a faked browser -------------------------------------------------------------------

type Handler = (e: Record<string, unknown>) => void;

function loadWorker(network: (url: string) => Response | Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: string | Request) => new URL(typeof r === "string" ? r : r.url, "https://app.test").pathname + new URL(typeof r === "string" ? r : r.url, "https://app.test").search;
  const store = (name: string) => stores.get(name) ?? stores.set(name, new Map()).get(name)!;
  const fetched: string[] = [];
  const doFetch = async (r: string | Request) => {
    const u = typeof r === "string" ? r : r.url;
    fetched.push(new URL(u, "https://app.test").pathname);
    return network(new URL(u, "https://app.test").pathname);
  };
  const caches = {
    open: async (name: string) => ({
      match: async (r: string | Request) => store(name).get(key(r))?.clone(),
      put: async (r: string | Request, res: Response) => void store(name).set(key(r), res),
      add: async (r: string | Request) => {
        const res = await doFetch(r);
        if (!res.ok) throw new Error("bad");
        store(name).set(key(r), res);
      },
    }),
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
  };
  const handlers: Record<string, Handler> = {};
  const self = { location: { origin: "https://app.test" }, addEventListener: (t: string, h: Handler) => void (handlers[t] = h) };
  vm.runInNewContext(fs.readFileSync(path.join(root, "public/sw.js"), "utf8"), { self, caches, fetch: doFetch, URL, Response, Promise, Set, Array, Error });

  const run = async (type: string, extra: Record<string, unknown> = {}) => {
    let waited: Promise<unknown> = Promise.resolve();
    let responded: Promise<Response> | undefined;
    handlers[type]({ waitUntil: (p: Promise<unknown>) => (waited = p), respondWith: (p: Promise<Response>) => (responded = Promise.resolve(p)), ...extra });
    await waited;
    return responded ? await responded : undefined;
  };
  const req = (url: string, over: Record<string, unknown> = {}) => ({ url: "https://app.test" + url, method: "GET", mode: "cors", ...over });
  return { stores, fetched, run, req, handlers, store };
}

const page = (body: string) => new Response(body, { status: 200 });
const html = `<link href="/_next/static/css/app.css"><script src="/_next/static/chunks/a.js"></script>`;
const online = (p: string) => (p === OFFLINE_PATH ? page(html) : p.startsWith("/_next/static/") ? page("asset " + p) : p.startsWith("/pwa-icons/") ? page("png") : page("private page " + p));

describe("the service worker", () => {
  it("keeps the offline page, its own styles and the icons when it installs, and nothing else", async () => {
    const w = loadWorker(online);
    await w.run("install");
    const kept = [...w.store("qc-static-v1").keys()].sort();
    expect(kept).toEqual(["/_next/static/chunks/a.js", "/_next/static/css/app.css", "/offline", "/pwa-icons/apple-180.png", "/pwa-icons/icon-192.png", "/pwa-icons/icon-512.png"]);
  });

  it("does not install if the offline page cannot be fetched", async () => {
    const w = loadWorker(() => new Response("no", { status: 500 }));
    await expect(w.run("install")).rejects.toThrow();
  });

  it("never touches API calls, the worker file, other sites, or anything that is not a GET", async () => {
    const w = loadWorker(online);
    await w.run("install");
    for (const r of [w.req("/api/documents"), w.req("/api/share/abc/view"), w.req("/sw.js"), w.req("/api/invoices", { method: "POST" }), { url: "https://other.test/x.js", method: "GET", mode: "cors" }, w.req("/invoices/1", { method: "POST", mode: "navigate" })]) {
      expect(await w.run("fetch", { request: r })).toBeUndefined(); // no respondWith: the browser does its normal thing
    }
  });

  it("loads pages from the network every time and never stores them", async () => {
    const w = loadWorker(online);
    await w.run("install");
    const before = [...w.store("qc-static-v1").keys()].length;
    for (let i = 0; i < 2; i++) {
      const res = await w.run("fetch", { request: w.req("/invoices/42?x=1", { mode: "navigate" }) });
      expect(await res!.text()).toBe("private page /invoices/42");
    }
    expect(w.fetched.filter((p) => p === "/invoices/42")).toHaveLength(2); // asked the network both times
    expect([...w.store("qc-static-v1").keys()].length).toBe(before);
    expect([...w.store("qc-static-v1").keys()].some((k) => k.includes("invoices"))).toBe(false);
  });

  it("shows the offline page only when the network cannot be reached (an error reply is passed on as it is)", async () => {
    // the network answers for the offline page, the styles and the icons (install), but not for the app's own pages
    const w = loadWorker((p) => (p === OFFLINE_PATH || p.startsWith("/_next/") || p.startsWith("/pwa-icons/") ? online(p) : Promise.reject(new TypeError("Failed to fetch"))));
    await w.run("install");
    const res = await w.run("fetch", { request: w.req("/dashboard", { mode: "navigate" }) });
    expect(await res!.text()).toBe(html);

    const broken = loadWorker((p) => (p === "/dashboard" ? new Response("server error", { status: 500 }) : online(p)));
    await broken.run("install");
    const r2 = await broken.run("fetch", { request: broken.req("/dashboard", { mode: "navigate" }) });
    expect(r2!.status).toBe(500);
    expect(await r2!.text()).toBe("server error");
  });

  it("falls back to a plain message if even the offline page is missing", async () => {
    const w = loadWorker(() => Promise.reject(new TypeError("Failed to fetch")));
    const res = await w.run("fetch", { request: w.req("/dashboard", { mode: "navigate" }) });
    expect(res!.status).toBe(503);
  });

  it("keeps the hashed static files after the first load, and only good replies", async () => {
    let calls = 0;
    const w = loadWorker((p) => (p === OFFLINE_PATH ? page(html) : p === "/_next/static/x.js" ? (calls++, page("js")) : p === "/_next/static/missing.js" ? new Response("no", { status: 404 }) : page("x")));
    await w.run("install");
    for (let i = 0; i < 3; i++) expect(await (await w.run("fetch", { request: w.req("/_next/static/x.js", { mode: "no-cors" }) }))!.text()).toBe("js");
    expect(calls).toBe(1);
    await w.run("fetch", { request: w.req("/_next/static/missing.js") });
    expect(w.store("qc-static-v1").has("/_next/static/missing.js")).toBe(false);
  });

  it("deletes its own older caches when a new version takes over, and no one else's", async () => {
    const w = loadWorker(online);
    w.store("qc-static-v0").set("/old", page("old"));
    w.store("someone-else").set("/mine", page("mine"));
    await w.run("install");
    await w.run("activate");
    expect([...w.stores.keys()].sort()).toEqual(["qc-static-v1", "someone-else"]);
  });

  it("can be asked to clear everything it holds", async () => {
    const w = loadWorker(online);
    await w.run("install");
    await w.run("message", { data: { type: "clear-caches" } });
    expect([...w.stores.keys()]).toEqual([]);
    await w.run("message", { data: { type: "something-else" } }); // ignored
  });
});
