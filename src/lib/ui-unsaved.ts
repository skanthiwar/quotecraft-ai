/**
 * Whether following a link would take the person away from this page (a different page of this site), as opposed to a link to the same
 * page, an anchor on it, or another site / a new tab. Used to ask "leave without saving?" only when it matters.
 */
export function leavesThisPage(linkHref: string, currentHref: string): boolean {
  let link: URL;
  let current: URL;
  try {
    current = new URL(currentHref);
    link = new URL(linkHref, current);
  } catch {
    return false;
  }
  if (link.origin !== current.origin) return false; // another site opens in its own way; the browser's own prompt covers a real unload
  return link.pathname !== current.pathname || link.search !== current.search;
}

/** True when the two sets of form values differ. Values are plain strings, so a JSON comparison is exact. */
export const isDirty = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
