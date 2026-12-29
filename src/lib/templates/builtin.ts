import type { TemplateType } from "@/db/schema/documents";
import type { ProposalTemplateContent, QuotationTemplateContent } from "./schemas";

/**
 * Starter templates that ship with the app. Rules for what goes in them:
 *  - NO prices (rates are blank) and no client details.
 *  - NO prewritten prose. Every proposal section starts EMPTY and shows an example in its box
 *    (a "placeholder") that says what to write there. Empty sections do not print on the PDF, so
 *    nothing the user forgets to fill in can reach a client, and no text is ever put in their mouth.
 *  - Examples are marked "e.g." and are only ever shown in the empty box, never saved or printed.
 *  - Each template has its own sections and its own examples, so a website proposal, a marketing
 *    proposal and a consulting proposal read differently.
 */
export interface Placeholders {
  /** Example for the project title field (quotations). */
  title?: string;
  /** Example for the notes field (quotations). */
  notes?: string;
  /** Example for each proposal section's box, by section id. */
  sections?: Record<string, string>;
}

export interface BuiltinTemplate<T> {
  id: string; // always "builtin:<slug>"
  type: TemplateType;
  name: string;
  description: string;
  content: T;
  placeholders: Placeholders;
}

const line = (id: string, description: string, quantity = "1") => ({ id, description, quantity, unitPrice: "" });
const form = (lines: ReturnType<typeof line>[]): QuotationTemplateContent["form"] => ({
  currency: "INR",
  lines,
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
});

/** Builds a proposal template whose sections are all empty, each with its own example. */
function outline(rows: [id: string, heading: string, example: string][]) {
  return {
    sections: rows.map(([id, heading]) => ({ id, heading, body: "" })),
    hints: Object.fromEntries(rows.map(([id, , example]) => [id, example])),
  };
}

export const BUILTIN_QUOTATIONS: BuiltinTemplate<QuotationTemplateContent>[] = [
  {
    id: "builtin:quote-website",
    type: "quotation",
    name: "Website design and development",
    description: "A clear, itemised quote for a website build, from first design to launch day.",
    content: {
      title: "",
      notes: "",
      form: form([
        line("w1", "UI/UX design (wireframes and visual design)"),
        line("w2", "Front-end development (responsive pages)"),
        line("w3", "Content entry and basic SEO setup"),
        line("w4", "Testing, deployment and launch support"),
      ]),
    },
    placeholders: {
      title: "e.g. Corporate website for Sample Retail",
      notes: "e.g. Hosting and domain are not included. Prices are valid for 30 days.",
    },
  },
  {
    id: "builtin:quote-branding",
    type: "quotation",
    name: "Branding and design package",
    description: "Everything a new brand needs, itemised: logo, guidelines, stationery and a social media kit.",
    content: {
      title: "",
      notes: "",
      form: form([
        line("b1", "Logo design (concepts and final files)"),
        line("b2", "Brand guidelines (colours, typography, usage)"),
        line("b3", "Business card and letterhead design"),
        line("b4", "Social media profile kit"),
      ]),
    },
    placeholders: {
      title: "e.g. Brand identity for Sample Retail",
      notes: "e.g. Includes 2 rounds of revisions. Source files are shared after full payment.",
    },
  },
  {
    id: "builtin:quote-retainer",
    type: "quotation",
    name: "Monthly retainer",
    description: "A simple recurring quote for ongoing monthly work. Set the number of months and your rate.",
    content: {
      title: "",
      notes: "",
      form: form([line("r1", "Monthly service retainer")]),
    },
    placeholders: {
      title: "e.g. Social media management, April to June",
      notes: "e.g. Billed monthly in advance. Covers up to 20 hours of work each month.",
    },
  },
];

const website = outline([
  ["p1", "Introduction", "e.g. Thank you for considering us for the new Sample Retail website. Here is how we would approach it, in plain terms."],
  ["p2", "What you need", "e.g. A modern website that works well on phones, takes enquiries online and is easy for your team to update."],
  ["p3", "Pages and features", "Start each line with “- ” for a bullet list. e.g.\n- Home, About, Services and Contact pages\n- Enquiry form that emails you\n- Blog with 3 starter posts"],
  ["p4", "Design approach", "e.g. Two design ideas for the home page. You pick one, and we apply it to every page. Includes 2 rounds of changes."],
  ["p5", "Technology and hosting", "e.g. Built with Next.js and hosted on Vercel. Domain and hosting costs are paid by you directly."],
  ["p6", "Deliverables", "e.g.\n- Approved page designs\n- A tested, live website\n- Handover of files and logins"],
  ["p7", "Timeline", "e.g. Week 1: design. Weeks 2 to 3: build. Week 4: testing and launch. The clock starts when we receive the advance."],
  ["p8", "What we need from you", "e.g. Your logo, brand colours, page text and photos by the end of week 1, and feedback within 3 working days."],
  ["p9", "Not included", "e.g.\n- Copywriting and photography\n- Features not listed above\n- Ongoing maintenance after launch"],
  ["p10", "Payment terms", "e.g. 50% advance before work starts and 50% on launch. Invoices are due within 7 days."],
  ["p11", "Next steps", "e.g. Reply to this proposal to accept. We will send the invoice and book a kick-off call."],
]);

const marketing = outline([
  ["m1", "Introduction", "e.g. Thank you for the chance to support Sample Retail's growth. This proposal explains what we would do each month and how we would measure it."],
  ["m2", "Your goals", "e.g. Increase online enquiries by 30% in six months and build a steady following on Instagram and LinkedIn."],
  ["m3", "Our approach", "e.g. We start with a short audit of your current channels, agree a plan with you, then run and improve campaigns every week."],
  ["m4", "Channels and activities", "Start each line with “- ” for a bullet list. e.g.\n- 12 social posts a month (Instagram and LinkedIn)\n- 2 email newsletters a month\n- Google Ads management"],
  ["m5", "Reporting", "e.g. A one-page report by the 5th of every month, and a 30-minute review call to talk through it."],
  ["m6", "First 90 days", "e.g. Month 1: audit and plan. Month 2: campaigns go live. Month 3: review results and improve what works."],
  ["m7", "Fees and advertising budget", "e.g. A fixed monthly fee for our work. Advertising spend is separate and paid by you directly to the platforms."],
  ["m8", "Not included", "e.g.\n- Video production\n- Photography\n- Work on channels not listed above"],
  ["m9", "Payment terms", "e.g. Billed monthly in advance. Invoices are due within 7 days. One month's notice to pause or stop."],
  ["m10", "Next steps", "e.g. Reply to accept and we will schedule the kick-off call within the week."],
]);

const consulting = outline([
  ["c1", "Introduction", "e.g. Thank you for talking us through the situation at Sample Retail. This proposal sets out how we can help."],
  ["c2", "The challenge", "e.g. Your sales team loses track of leads, and monthly reporting takes two days of manual work."],
  ["c3", "Our approach", "e.g. We begin by listening: interviews with your team. Then we analyse what we find and recommend practical fixes."],
  ["c4", "Scope of work", "Start each line with “- ” for a bullet list. e.g.\n- Interviews with 5 team members\n- Review of your current process and tools\n- Written recommendations and a priority list"],
  ["c5", "What you will receive", "e.g. A written report, a one-hour presentation to your team, and a prioritised action plan."],
  ["c6", "Timeline", "e.g. Week 1: interviews. Week 2: analysis. Week 3: report and presentation."],
  ["c7", "Your responsibilities", "e.g. Access to the right people within 2 working days of each request, and the documents we ask for."],
  ["c8", "Fees", "e.g. A fixed fee for the work above. Anything beyond it is agreed with you in writing first."],
  ["c9", "Payment terms", "e.g. 50% to begin, 50% on delivery of the report. Invoices are due within 7 days."],
  ["c10", "Next steps", "e.g. Reply to accept this proposal and we will confirm the start date."],
]);

export const BUILTIN_PROPOSALS: BuiltinTemplate<ProposalTemplateContent>[] = [
  {
    id: "builtin:prop-website",
    type: "proposal",
    name: "Website project",
    description: "A complete proposal for a website project, from pages and design to timeline and terms.",
    content: { title: "", sections: website.sections },
    placeholders: { sections: website.hints },
  },
  {
    id: "builtin:prop-marketing",
    type: "proposal",
    name: "Marketing services",
    description: "Show clients exactly what you will do each month, how you will report, and what it costs.",
    content: { title: "", sections: marketing.sections },
    placeholders: { sections: marketing.hints },
  },
  {
    id: "builtin:prop-consulting",
    type: "proposal",
    name: "Consulting engagement",
    description: "A structured proposal for advisory work: the challenge, your approach and what the client receives.",
    content: { title: "", sections: consulting.sections },
    placeholders: { sections: consulting.hints },
  },
];

export const BUILTIN_TEMPLATES: BuiltinTemplate<QuotationTemplateContent | ProposalTemplateContent>[] = [
  ...BUILTIN_QUOTATIONS,
  ...BUILTIN_PROPOSALS,
];

export function getBuiltinTemplate(type: TemplateType, id: string) {
  return BUILTIN_TEMPLATES.find((t) => t.id === id && t.type === type) ?? null;
}
