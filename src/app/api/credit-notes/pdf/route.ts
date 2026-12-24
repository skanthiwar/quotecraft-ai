import { handleQuotePdf } from "@/lib/pdf/quote-pdf-handler";

// Same engine and layout as invoices, headed "Credit note".
export const POST = (request: Request) => handleQuotePdf(request, "credit_note");
