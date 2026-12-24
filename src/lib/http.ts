/** Largest JSON body we accept. The biggest real document (40 proposal sections) is about 400 KB. */
export const MAX_JSON_BYTES = 1_000_000;

/**
 * Reads a JSON request body, refusing anything larger than `maxBytes` BEFORE parsing it.
 * Throws on too-large, empty or invalid JSON, so callers keep their existing try/catch.
 */
export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("Request body too large");
  const text = await request.text();
  if (text.length > maxBytes) throw new Error("Request body too large");
  return JSON.parse(text);
}
