import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { MAX_BILL_BYTES, checkBill, cleanBillName } from "@/lib/expenses/bill";
import { getBill, removeBill, saveBill } from "@/lib/expenses/bills";
import { rateLimited } from "@/lib/rate-limit";

// Everything here is scoped to the signed-in workspace (from the session). Another workspace's expense is simply "not found".

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Expense not found" }, { status: 404 });

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const bill = await getBill(getDb(), session.workspaceId, id.data);
  if (!bill) return new Response(null, { status: 404 });
  const isPdf = bill.mime === "application/pdf";
  const ext = bill.mime === "image/png" ? "png" : bill.mime === "image/jpeg" ? "jpg" : "pdf";
  const name = (bill.fileName || `bill.${ext}`).replace(/[^\w. -]/g, "_");
  return new Response(new Uint8Array(bill.data), {
    headers: {
      "Content-Type": bill.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      // A PDF is always downloaded, never rendered inside our own pages. A photo may show inline.
      "Content-Disposition": `${isPdf ? "attachment" : "inline"}; filename="${name}"`,
    },
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "bills");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  // Cheap early rejection of huge bodies before reading them.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BILL_BYTES + 64 * 1024) return Response.json({ error: "A bill must be 1 MB or smaller. Take a smaller photo or use a PDF." }, { status: 413 });

  let file: unknown;
  try {
    file = (await request.formData()).get("bill");
  } catch {
    return Response.json({ error: "We could not read that upload. Please choose the file again." }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ error: "Choose a photo or PDF to upload." }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = checkBill(bytes); // size + real file type from the content
  if (!checked.ok) return Response.json({ error: checked.error }, { status: 422 });

  const r = await saveBill(getDb(), session.workspaceId, session.user.id, id.data, { bytes: Buffer.from(bytes), mime: checked.mime, fileName: cleanBillName(file.name) });
  if (!r.ok) {
    if (r.reason === "not_found") return notFound();
    return Response.json({ error: r.message }, { status: 413 });
  }
  await audit(session, "expense.bill", "Attached a bill to an expense", id.data);
  return Response.json({ ok: true }, { status: 201 });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  if (!(await removeBill(getDb(), session.workspaceId, id.data))) return Response.json({ error: "There is no bill on this expense." }, { status: 404 });
  await audit(session, "expense.bill_remove", "Removed a bill from an expense", id.data);
  return Response.json({ ok: true });
}
