import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { checkLogo, MAX_LOGO_BYTES } from "@/lib/business/logo";
import { getSignature, removeSignature, saveSignature } from "@/lib/business/profile";
import { rateLimited } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";

// Everything here is scoped to the signed-in user's workspace (from the session).

export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const logo = await getSignature(getDb(), session.workspaceId);
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logo.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
}

export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "settings");
  if (denied) return denied;
  const limited = await rateLimited(session, "upload");
  if (limited) return limited;

  // Cheap early rejection of huge bodies before reading them.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_LOGO_BYTES + 64 * 1024) {
    return Response.json({ error: "The signature must be 256 KB or smaller." }, { status: 413 });
  }

  let file: unknown;
  try {
    file = (await request.formData()).get("signature");
  } catch {
    return Response.json({ error: "We could not read that upload. Please choose the image again." }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ error: "Choose an image to upload." }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = checkLogo(bytes); // size + real file type from content
  if (!checked.ok) return Response.json({ error: checked.error }, { status: 422 });

  await saveSignature(getDb(), session.workspaceId, { bytes: Buffer.from(bytes), mime: checked.format.mime });
  await audit(session, "signature.update", "Uploaded a new signature");
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "settings");
  if (denied) return denied;
  const limited = await rateLimited(session, "upload");
  if (limited) return limited;
  await removeSignature(getDb(), session.workspaceId);
  await audit(session, "signature.delete", "Removed the signature");
  return Response.json({ ok: true });
}
