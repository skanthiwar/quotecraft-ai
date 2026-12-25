import type { ShareView } from "@/components/share/share-link-panel";
import type { ShareState } from "./repo";

/** The link as plain data for the client component (dates become text). */
export const toShareView = (s: ShareState | null): ShareView | null =>
  s && { active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt?.toISOString() ?? null, lastViewedAt: s.lastViewedAt?.toISOString() ?? null };
