import type { DocumentType } from "@/db/schema/documents";
import type { ProposalTemplateContent, QuotationTemplateContent } from "./schemas";

/**
 * Starter templates that ship with the app. Rules for what goes in them:
 *  - NO prices (rates are blank) and no client details.
 *  - NO commercial or legal terms (payment terms, refunds, ownership): those are the user's to write.
 *    Those sections are left with an EMPTY body, so they do not print until filled in, and the editor
 *    shows its usual hint for the heading.
 *  - NO instructions to the user inside a body: a section with text prints on the PDF, so anything
 *    that needs the user's input is left empty instead of containing a "fill this in" sentence.
 */
export interface BuiltinTemplate<T> {
  id: string; // always "builtin:<slug>"
  type: DocumentType;
  name: string;
  description: string;
  content: T;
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
const sec = (id: string, heading: string, body: string) => ({ id, heading, body });

export const BUILTIN_QUOTATIONS: BuiltinTemplate<QuotationTemplateContent>[] = [
  {
    id: "builtin:quote-website",
    type: "quotation",
    name: "Website design and development",
    description: "Design, build, content and launch, with a rate for each.",
    content: {
      title: "Website design and development",
      notes: "",
      form: form([
        line("w1", "UI/UX design (wireframes and visual design)"),
        line("w2", "Front-end development (responsive pages)"),
        line("w3", "Content entry and basic SEO setup"),
        line("w4", "Testing, deployment and launch support"),
      ]),
    },
  },
  {
    id: "builtin:quote-branding",
    type: "quotation",
    name: "Branding and design package",
    description: "Logo, brand guidelines and core stationery.",
    content: {
      title: "Branding and design package",
      notes: "",
      form: form([
        line("b1", "Logo design (concepts and final files)"),
        line("b2", "Brand guidelines (colours, typography, usage)"),
        line("b3", "Business card and letterhead design"),
        line("b4", "Social media profile kit"),
      ]),
    },
  },
  {
    id: "builtin:quote-retainer",
    type: "quotation",
    name: "Monthly retainer",
    description: "A recurring monthly service, quoted per month.",
    content: {
      title: "Monthly retainer",
      notes: "",
      form: form([line("r1", "Monthly service retainer")]),
    },
  },
];

export const BUILTIN_PROPOSALS: BuiltinTemplate<ProposalTemplateContent>[] = [
  {
    id: "builtin:prop-website",
    type: "proposal",
    name: "Website project",
    description: "Introduction, scope, deliverables and exclusions for a website build. You add the timeline and payment terms.",
    content: {
      title: "Website design and development proposal",
      sections: [
        sec("p1", "Introduction", "Thank you for the opportunity to work with you. This proposal explains how we would design and build your website, what you will receive, and how we would work together."),
        sec("p2", "Understanding of your requirements", ""),
        sec("p3", "Proposed solution", "We will design a clean, responsive website around your content and your customers' needs, build it, test it, and launch it with your support."),
        sec("p4", "Scope of work", "- Page structure and wireframes\n- Visual design for the agreed pages\n- Responsive front-end development\n- Contact form and basic SEO setup\n- Testing on common devices and browsers\n- Launch support"),
        sec("p5", "Deliverables", "- Approved designs\n- A tested, live website\n- Handover of files and access"),
        sec("p6", "Estimated timeline", ""),
        sec("p7", "Assumptions", "- Content (text and images) is provided by the client\n- Feedback is shared within an agreed time\n- The number of revision rounds is as agreed"),
        sec("p8", "Exclusions", "- Hosting and domain charges\n- Copywriting and photography unless agreed\n- Features not listed in the scope of work"),
        sec("p9", "Payment terms", ""),
        sec("p10", "Closing", "To accept, reply to this proposal. We will confirm the start date and the first steps."),
      ],
    },
  },
  {
    id: "builtin:prop-marketing",
    type: "proposal",
    name: "Marketing services",
    description: "Monthly digital marketing engagement: goals, activities, reporting.",
    content: {
      title: "Digital marketing services proposal",
      sections: [
        sec("m1", "Introduction", "Thank you for considering us as your marketing partner. This proposal sets out how we would help you reach more of the right customers."),
        sec("m2", "Executive summary", "We propose a monthly engagement covering strategy, content, campaign management and reporting, with a review each month so the plan keeps improving."),
        sec("m3", "Understanding of your requirements", ""),
        sec("m4", "Scope of work", "- Marketing plan and channel selection\n- Content calendar and creative\n- Campaign setup and management\n- Monthly performance report and review call"),
        sec("m5", "Project milestones", "- Month 1: audit, strategy and setup\n- Month 2 onwards: campaigns, content and optimisation"),
        sec("m6", "Assumptions", ""),
        sec("m7", "Exclusions", "- Services not listed in the scope of work"),
        sec("m8", "Payment terms", ""),
        sec("m9", "Closing", "If this looks right, let us know and we will schedule a kick-off call."),
      ],
    },
  },
  {
    id: "builtin:prop-consulting",
    type: "proposal",
    name: "Consulting engagement",
    description: "A general professional-services proposal you can adapt to any field.",
    content: {
      title: "Consulting proposal",
      sections: [
        sec("c1", "Introduction", "Thank you for discussing your needs with us. This proposal summarises our understanding and how we propose to help."),
        sec("c2", "Understanding of your requirements", ""),
        sec("c3", "Proposed solution", ""),
        sec("c4", "Scope of work", "- Discovery and information gathering\n- Analysis and recommendations\n- Delivery of the agreed outputs\n- Review and handover"),
        sec("c5", "Deliverables", ""),
        sec("c6", "Estimated timeline", ""),
        sec("c7", "Assumptions", ""),
        sec("c8", "Payment terms", ""),
        sec("c9", "Closing", "Reply to accept this proposal and we will confirm the start date."),
      ],
    },
  },
];

export const BUILTIN_TEMPLATES: BuiltinTemplate<QuotationTemplateContent | ProposalTemplateContent>[] = [
  ...BUILTIN_QUOTATIONS,
  ...BUILTIN_PROPOSALS,
];

export function getBuiltinTemplate(type: DocumentType, id: string) {
  return BUILTIN_TEMPLATES.find((t) => t.id === id && t.type === type) ?? null;
}
