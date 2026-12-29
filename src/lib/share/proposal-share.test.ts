import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";

let db: AppDb;
let sessionWorkspace: string | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "ps0", name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { PublicProposalView } from "@/components/share/public-proposal-view";
import { GET as pdfGet } from "@/app/api/share/[token]/pdf/route";
import { DELETE as shareDelete, POST as sharePost } from "@/app/api/documents/[id]/share/route";
import { POST as emailPost } from "@/app/api/documents/[id]/email/route";
import { listDocumentEmails } from "@/lib/email/document-mail-service";
import { loadPublicDocument } from "./public-document";
import { loadPublicProposal } from "./public-proposal";
import { findByToken } from "./repo";

const realFetch = globalThis.fetch;
const stubResend = (mock: (url: string, init: RequestInit & { body: string }) => Promise<Response>) =>
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? mock(String(url), init as never) : realFetch(url as never, init)));

const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const req = (method = "GET") => new Request("https://app.example.com/x", { method });
const sections = [
  { id: "s1", heading: "Overview", body: "A modern website for <b>Laksh</b>.\n\nSecond paragraph." },
  { id: "s2", heading: "Scope of work", body: "- Design\n- Development\n- Hosting" },
  { id: "s3", heading: "Empty body", body: "   " },
  { id: "s4", heading: "", body: "no heading, left out" },
];
const proposal = (extra: Record<string, unknown> = {}) => ({ type: "proposal", clientName: "Laksh Aluminum Works", title: "Website proposal", sections, ...extra });

describe("sharing and emailing a proposal (real migrations, in-memory Postgres)", () => {
  let ws = "";
  let other = "";
  let clientId = "";
  const fetchMock = vi.fn();

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (const [i, n] of [[0, "Studio Zero"], [1, "Other Studio"]] as const) {
      await db.insert(schema.user).values({ id: `ps${i}`, name: "U", email: `ps${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `ps${i}` }).returning();
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: n });
      if (i === 0) ws = w.id;
      else other = w.id;
    }
    const [c] = await db.insert(schema.clients).values({ workspaceId: ws, name: "Laksh Aluminum Works", city: "Pune" }).returning();
    clientId = c.id;
  });
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    stubResend(fetchMock);
    sessionWorkspace = ws;
  });
  afterEach(() => vi.unstubAllGlobals());

  async function make(status?: "sent" | "accepted" | "rejected", input: unknown = proposal({ clientId })) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws, "ps0", p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws, r.id, status);
    return r.id;
  }
  async function link(id: string) {
    const res = await sharePost(req("POST"), ctx({ id }));
    expect(res.status).toBe(200);
    const body = await res.json();
    return (body.share?.token ?? body.token) as string;
  }

  it("makes a link for a Sent proposal, but not for a draft, and not for another workspace's", async () => {
    const draft = await make();
    expect((await sharePost(req("POST"), ctx({ id: draft }))).status).toBe(422);
    const id = await make("sent");
    sessionWorkspace = other;
    expect((await sharePost(req("POST"), ctx({ id }))).status).toBe(404);
    sessionWorkspace = ws;
    expect(await link(id)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("shows the client the saved sections, the business, the client details and the status, and leaves out empty sections", async () => {
    const id = await make("sent");
    const shared = (await findByToken(db, await link(id)))!;
    const pub = (await loadPublicProposal(shared))!;
    expect(pub).toMatchObject({ kind: "proposal", status: "sent" });
    expect(pub.pdf.seller.name).toBe("Studio Zero");
    expect(pub.pdf.clientName).toBe("Laksh Aluminum Works");
    expect(pub.pdf.clientDetails?.join(" ")).toContain("Pune");
    expect(pub.pdf.sections.map((s) => s.heading)).toEqual(["Overview", "Scope of work"]);
    // The money loader never builds a proposal, and the proposal loader never builds a quotation.
    expect(await loadPublicDocument(shared)).toBeNull();
    const quote = prepareDocument({ type: "quotation", clientName: "C", title: "Q", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" } });
    if (!quote.ok) throw new Error("q");
    const q = await createDocument(db, ws, "ps0", quote.doc);
    if (!q.ok) throw new Error("q");
    await setDocumentStatus(db, ws, q.id, "sent");
    expect(await loadPublicProposal((await findByToken(db, await link(q.id)))!)).toBeNull();
  });

  it("shows nothing for a proposal with no written content, and stops working when the link is turned off", async () => {
    const empty = await make("sent", proposal({ sections: [{ id: "a", heading: "Only heading", body: "" }] }));
    expect(await loadPublicProposal((await findByToken(db, await link(empty)))!)).toBeNull();
    const id = await make("sent");
    const token = await link(id);
    expect(await findByToken(db, token)).not.toBeNull();
    expect((await shareDelete(req("DELETE"), ctx({ id }))).status).toBe(200);
    expect(await findByToken(db, token)).toBeNull();
    expect((await pdfGet(req(), ctx({ token }))).status).toBe(404);
  });

  it("the page escapes what was typed, shows bullets as a list and carries the download link and the open counter", async () => {
    const id = await make("accepted");
    const token = await link(id);
    const pub = (await loadPublicProposal((await findByToken(db, token))!))!;
    const html = renderToStaticMarkup(createElement(PublicProposalView, { doc: pub, token }));
    expect(html).toContain("Overview");
    expect(html).toContain("Scope of work");
    expect(html).toContain("<li");
    expect(html).toContain("Design");
    expect(html).toContain("&lt;b&gt;Laksh&lt;/b&gt;");
    expect(html).not.toContain("<b>Laksh</b>");
    expect(html).toContain(`/api/share/${token}/pdf`);
    expect(html).toContain("Accepted");
    expect(html).not.toContain("Empty body");
    expect(html).not.toContain("no heading, left out");
    expect(html).not.toMatch(/₹|Total|GST/); // a proposal carries no prices
  });

  it("the public PDF is the proposal PDF, for anyone holding the link", async () => {
    const id = await make("sent");
    const token = await link(id);
    const res = await pdfGet(req(), ctx({ token }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/proposal-Laksh-Aluminum-Works\.pdf/);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("emails the link and the PDF from the business name, with no money figures, and records it", async () => {
    const id = await make("sent");
    const res = await emailPost(new Request("https://quotecraft.example.org/api/documents/x/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "Client@Example.com", replyTo: "hello@studio.example", message: "Here is our proposal." }) }), ctx({ id }));
    expect(res.status).toBe(200);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.from).toBe("Studio Zero <noreply@mail.example.com>");
    expect(body.to).toEqual(["client@example.com"]);
    expect(body.subject).toBe("Proposal from Studio Zero");
    expect(body.text).toContain("Studio Zero has sent you a proposal.");
    expect(body.text).toContain("Here is our proposal.");
    expect(body.text).toMatch(/https:\/\/quotecraft\.example\.org\/share\/[A-Za-z0-9_-]{43}/);
    expect(body.text).not.toMatch(/₹|Total/);
    expect(body.attachments[0].filename).toBe("proposal-Laksh-Aluminum-Works.pdf");
    expect(Buffer.from(body.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(await listDocumentEmails(db, ws, id)).toMatchObject([{ toEmail: "client@example.com", status: "sent" }]);
  });

  it("will not email a draft proposal, or another workspace's", async () => {
    const draft = await make();
    const send = (id: string) => emailPost(new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "c@example.com", replyTo: "a@b.com", message: "" }) }), ctx({ id }));
    expect((await (await send(draft)).json()).reason).toBe("draft");
    const id = await make("sent");
    sessionWorkspace = other;
    expect((await send(id)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
