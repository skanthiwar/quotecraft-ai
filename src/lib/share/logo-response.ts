import { getDb } from "@/db";
import { sniffLogo } from "@/lib/business/logo";
import { getLogo } from "@/lib/business/profile";

const gone = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

/**
 * The business logo for a client-facing page. The caller has already proved the link is valid and passes the workspace the link belongs
 * to, so only that business's own logo can be reached. The file type comes from the bytes, never from what was stored.
 */
export async function logoResponse(workspaceId: string | null | undefined): Promise<Response> {
  if (!workspaceId) return gone();
  const logo = await getLogo(getDb(), workspaceId);
  const format = logo ? sniffLogo(logo.bytes) : null;
  if (!logo || !format) return gone();
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": format.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
      "Content-Disposition": "inline",
    },
  });
}
