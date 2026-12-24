import { handleQuotePdf } from "@/lib/pdf/quote-pdf-handler";

// Same engine and layout as quotations, as a tax invoice. Node.js runtime is the default (see the quotations route).
export const POST = (request: Request) => handleQuotePdf(request, "invoice");
