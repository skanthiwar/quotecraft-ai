// Plain module (no "use client"): the New expense page is a server page and calls emptyExpense(). Anything exported from a "use client" file is only a reference on the server.

export interface ExpenseValues {
  spentOn: string;
  amount: string;
  gst: string;
  category: string;
  vendor: string;
  vendorGstin: string;
  billNumber: string;
  method: string;
  note: string;
  clientId: string;
  /** The bill's own currency and amount, when it was not in rupees. Reference only. */
  originalCurrency: string;
  originalAmount: string;
}

export const emptyExpense = (today: string): ExpenseValues => ({
  spentOn: today, amount: "", gst: "", category: "software", vendor: "", vendorGstin: "", billNumber: "", method: "bank_transfer", note: "", clientId: "", originalCurrency: "", originalAmount: "",
});
