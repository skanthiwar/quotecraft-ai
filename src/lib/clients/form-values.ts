// Plain module (no "use client"): a server page may call or read these. Anything exported from a "use client" file is only a reference on the server.

export interface ClientValues {
  name: string;
  email: string;
  phone: string;
  gstin: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  notes: string;
  /** "" means rupees. */
  currency: string;
}

export const emptyClient: ClientValues = {
  name: "", email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "", currency: "",
};
