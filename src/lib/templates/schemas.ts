import { z } from "zod";
import { proposalContentSchema, quotationContentSchema } from "@/lib/documents/schemas";

/** A template is a document without the client or dates. Same limits and shapes as real documents. */
export const quotationTemplateContent = quotationContentSchema.pick({ title: true, notes: true, form: true });
export const proposalTemplateContent = proposalContentSchema.pick({ title: true, sections: true });

export const MAX_TEMPLATES_PER_WORKSPACE = 50;

export const createTemplateSchema = z.object({
  fromDocumentId: z.uuid(),
  name: z.string().trim().min(1, "Give the template a name").max(80),
  description: z.string().trim().max(200).default(""),
});

export type QuotationTemplateContent = z.infer<typeof quotationTemplateContent>;
export type ProposalTemplateContent = z.infer<typeof proposalTemplateContent>;
