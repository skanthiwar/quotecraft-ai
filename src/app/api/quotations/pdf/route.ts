import { handleQuotePdf } from "@/lib/pdf/quote-pdf-handler";

// react-pdf needs the Node.js runtime. With cacheComponents enabled, Node.js
// is the default and the `runtime` export is not allowed, so nothing to set.
export const POST = (request: Request) => handleQuotePdf(request, "quotation");
