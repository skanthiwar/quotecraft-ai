// Plain module (no database, no "use client"): the words shown in Settings and returned by the API, in one place.

export const subscriptionBlockMessage =
  "This workspace has a paid subscription that is still being charged to your card. Cancel it in Plan and billing (it keeps Pro until the period you paid for ends), then hand the workspace over.";

/** What changes for the new owner, in plain words. One list, shown before an offer is sent and again before it is accepted. */
export const handoverConsequences = [
  "The new owner can manage billing, online payments and the daily summary, and can delete the account.",
  "You become an admin: you keep working in the workspace and can leave it afterwards.",
  "The saved online-payment keys (Pay now) are removed, because they belong to your Razorpay account. Pay now stays off until the new owner connects their own. Money from your clients must never keep going to your account.",
  "The daily summary email is switched off. The new owner can switch it on for their own address.",
  "Documents, clients, expenses, numbers and the business details (including your UPI ID and bank details) stay with the workspace. The new owner should check those details.",
] as const;

/** The same change, from the point of view of the person being offered the workspace. */
export const receiveConsequences = [
  "You become the owner: you manage billing, online payments and the daily summary, and you can delete the account.",
  "The current owner becomes an admin and keeps working in the workspace.",
  "The saved online-payment keys are removed, because they belong to the current owner's Razorpay account. Pay now stays off until you connect your own.",
  "The daily summary email is switched off. You can switch it on for your own address.",
  "Documents, clients, expenses, numbers and the business details (including the UPI ID and bank details printed on invoices) stay with the workspace. Check those details after accepting.",
] as const;
