"use client";

import Link from "next/link";
import { inputClass } from "@/components/ui/text-field";

export interface ClientOption {
  id: string;
  name: string;
  gstin?: string | null;
  /** The currency new documents for this client start in. Null or missing means rupees. */
  currency?: string | null;
}

/**
 * Client name box with an optional "saved client" dropdown above it.
 * Choosing a saved client fills in the name and links the document to that client
 * (so its address and GSTIN can be printed). Typing a different name unlinks it.
 */
export function ClientPicker({
  clients,
  clientId,
  clientName,
  onChange,
  label = "Client name",
  placeholder,
}: {
  clients: ClientOption[];
  clientId: string | null;
  clientName: string;
  onChange: (next: { clientId: string | null; clientName: string }) => void;
  label?: string;
  placeholder?: string;
}) {
  return (
    <div className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
      <label htmlFor="client-name">{label}</label>
      {clients.length > 0 && (
        <select
          aria-label="Choose a saved client"
          className={`${inputClass} border-border font-normal`}
          value={clientId ?? ""}
          onChange={(e) => {
            const picked = clients.find((c) => c.id === e.target.value);
            onChange(picked ? { clientId: picked.id, clientName: picked.name } : { clientId: null, clientName });
          }}
        >
          <option value="">Type a name, or choose a saved client…</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <input
        id="client-name"
        className={`${inputClass} border-border font-normal`}
        value={clientName}
        maxLength={120}
        placeholder={placeholder}
        onChange={(e) => {
          const name = e.target.value;
          const linked = clients.find((c) => c.id === clientId);
          onChange({ clientId: linked && linked.name === name ? clientId : null, clientName: name });
        }}
      />
      {clientId ? (
        <span className="font-normal text-success-ink">Linked to a saved client: their address and GSTIN print on the PDF.</span>
      ) : clients.length === 0 ? (
        <span className="font-normal text-ink-3">
          <Link href="/clients/new" className="font-semibold text-link hover:text-link-hover hover:underline">Save your clients</Link> to reuse their details.
        </span>
      ) : null}
    </div>
  );
}
