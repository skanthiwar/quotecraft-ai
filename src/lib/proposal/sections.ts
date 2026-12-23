/**
 * Proposal content model, shared by the editor, the HTML preview and the PDF.
 * A proposal is an ordered list of sections; each section is a heading plus
 * plain text. Plain text (not rich text) is deliberate for the MVP: it is
 * safe (nothing to sanitise), easy to validate, and easy for AI to fill later.
 */

export interface ProposalSection {
  id: string;
  heading: string;
  body: string;
}

export const LIMITS = { sections: 40, heading: 120, body: 10_000 } as const;

/** Default skeleton from the product brief. Bodies are EMPTY on purpose: no invented content. */
export const DEFAULT_SECTIONS: { heading: string; hint: string }[] = [
  { heading: "Introduction", hint: "A short, personal opening addressed to the client." },
  { heading: "Executive summary", hint: "The project and your proposed approach in a few sentences." },
  { heading: "Understanding of your requirements", hint: "What the client asked for, in your own words." },
  { heading: "Proposed solution", hint: "How you will solve it." },
  { heading: "Scope of work", hint: "What is included. Start a line with “- ” to make a bullet list." },
  { heading: "Deliverables", hint: "What the client will receive." },
  { heading: "Project milestones", hint: "Key stages and what happens at each." },
  { heading: "Estimated timeline", hint: "Expected duration and dependencies on the client." },
  { heading: "Pricing", hint: "Describe the pricing approach. Send exact figures in a quotation." },
  { heading: "Assumptions", hint: "What you are assuming to be true for this plan to hold." },
  { heading: "Exclusions", hint: "What is not included." },
  { heading: "Payment terms", hint: "Advance, milestones, due dates. Review wording carefully." },
  { heading: "Closing", hint: "Next steps and how to accept." },
];

export type Block = { type: "p"; text: string } | { type: "ul"; items: string[] };

/**
 * Turns plain text into blocks. A blank line starts a new paragraph; lines
 * starting with "- ", "* " or "• " become bullet items.
 */
export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ type: "p", text: para.join(" ") });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ type: "ul", items: list });
    list = null;
  };

  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (!line) {
      flushPara();
      flushList();
    } else if (bullet) {
      flushPara();
      (list ??= []).push(bullet[1]);
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

/** Sections that will appear in the document (a heading with some content). */
export function printableSections(sections: ProposalSection[]): ProposalSection[] {
  return sections.filter((s) => s.heading.trim() && s.body.trim());
}
