// Pure helpers, safe to import in the browser (no keys, no network).

export const MAX_BRIEF = 2000;
export const MIN_BRIEF = 20;
/** Most sections drafted in one go (keeps cost and reading time sensible). */
export const MAX_DRAFT_SECTIONS = 12;

/**
 * Headings the AI never writes. Money, payment, legal and ownership wording are the user's own
 * commitments to their client; a model must not make them up.
 */
const NEVER_DRAFT = /pric|payment|fee|cost|invoice|budget|terms|legal|liabil|warrant|refund|ownership|confidential|insurance|indemn|jurisdiction|gst|tax/i;

export interface EditorSectionLike {
  id: string;
  heading: string;
  body: string;
}

/** Sections the AI may fill: empty ones, with a heading, that are not money or legal wording. */
export function draftableSections<T extends EditorSectionLike>(sections: T[]): T[] {
  return sections.filter((s) => s.body.trim() === "" && s.heading.trim() !== "" && !NEVER_DRAFT.test(s.heading)).slice(0, MAX_DRAFT_SECTIONS);
}

/** Puts drafts into the sections that are STILL empty. Anything the user has written is never replaced. */
export function applyDraft<T extends EditorSectionLike>(sections: T[], bodies: Record<string, string>): { sections: T[]; filledIds: string[] } {
  const filledIds: string[] = [];
  const next = sections.map((s) => {
    const draft = bodies[s.id];
    if (s.body.trim() === "" && draft && draft.trim() !== "") {
      filledIds.push(s.id);
      return { ...s, body: draft };
    }
    return s;
  });
  return { sections: next, filledIds };
}
