"use client";

import { ChevronDown, ChevronUp, Download, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AiPanel } from "@/components/ai/ai-panel";
import { ClientPicker, type ClientOption } from "@/components/documents/client-picker";
import { SaveControls } from "@/components/documents/save-controls";
import { useSaveDocument } from "@/components/documents/use-save-document";
import { Button } from "@/components/ui/button";
import { applyDraft } from "@/lib/ai/sections";
import type { AiStatus } from "@/lib/ai/status";
import { DEFAULT_SECTIONS, LIMITS, printableSections, type ProposalSection } from "@/lib/proposal/sections";
import { ProposalPreview } from "./proposal-preview";

// "hint" is editor-only placeholder guidance; it is never sent or printed.
type EditorSection = ProposalSection & { hint?: string };

const inputClass =
  "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm placeholder:text-ink-3 hover:border-[#c4bcab]";

const initialSections: EditorSection[] = DEFAULT_SECTIONS.map((s, i) => ({
  id: `section-${i + 1}`,
  heading: s.heading,
  body: "",
  hint: s.hint,
}));

export interface SavedProposal {
  clientId?: string | null;
  clientName: string;
  title: string;
  /** `hint` is the example shown in an empty box (templates provide their own). It is never saved. */
  sections: { id: string; heading: string; body: string; hint?: string }[];
}

// Placeholder hints are not stored; bring them back for the standard headings.
const hintFor = (heading: string) =>
  DEFAULT_SECTIONS.find((d) => d.heading === heading)?.hint ?? "Write the content for this section.";

export function ProposalEditor({
  profileName = "",
  documentId,
  saved,
  clients = [],
  initialClient,
  ai,
}: {
  profileName?: string;
  documentId?: string;
  saved?: SavedProposal;
  clients?: ClientOption[];
  initialClient?: ClientOption;
  ai?: AiStatus;
}) {
  const [businessName, setBusinessName] = useState(profileName);
  const [clientId, setClientId] = useState<string | null>(saved?.clientId ?? initialClient?.id ?? null);
  const [clientName, setClientName] = useState(saved?.clientName ?? initialClient?.name ?? "");
  const [title, setTitle] = useState(saved?.title ?? "");
  const [sections, setSections] = useState<EditorSection[]>(
    saved ? saved.sections.map((s) => ({ ...s, hint: s.hint ?? hintFor(s.heading) })) : initialSections,
  );
  const saveState = useSaveDocument({
    type: "proposal",
    basePath: "/proposals",
    initialId: documentId,
    payload: { clientId, clientName, title, sections: sections.map(({ id, heading, body }) => ({ id, heading, body })) },
  });
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  // Sections the AI filled, so we can say "review me" until the user edits them.
  const [aiIds, setAiIds] = useState<Set<string>>(new Set());
  const latest = useRef(sections);
  useEffect(() => {
    latest.current = sections;
  }, [sections]);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (id: string, p: Partial<EditorSection>) => {
    setSections((all) => all.map((s) => (s.id === id ? { ...s, ...p } : s)));
    if ("body" in p) setAiIds((ids) => (ids.has(id) ? new Set([...ids].filter((x) => x !== id)) : ids));
  };
  const remove = (id: string) => setSections((all) => all.filter((s) => s.id !== id));
  const move = (index: number, dir: -1 | 1) =>
    setSections((all) => {
      const to = index + dir;
      if (to < 0 || to >= all.length) return all;
      const next = [...all];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  const add = () =>
    setSections((all) =>
      all.length >= LIMITS.sections
        ? all
        : [...all, { id: crypto.randomUUID(), heading: "New section", body: "", hint: "Write the content for this section." }],
    );

  const ready = printableSections(sections).length;
  const skipped = sections.length - ready;
  const canDownload = !!businessName.trim() && !!clientName.trim() && ready > 0;

  async function downloadPdf() {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch("/api/proposals/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          clientId,
          clientName,
          title,
          sections: sections.map(({ id, heading, body }) => ({ id, heading, body })),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "We could not create the PDF just now. Please try again.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("Content-Disposition")?.match(/filename="(.+)"/)?.[1] ?? "proposal.pdf";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not create the PDF just now. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="View" className="inline-flex rounded-sm border border-border bg-surface p-0.5">
          {(["edit", "preview"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`h-8 rounded-[6px] px-4 text-[13px] font-semibold capitalize ${
                tab === t ? "bg-ink text-white" : "text-ink-2 hover:bg-lavender-soft"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {skipped > 0 && (
          <span className="text-xs text-ink-3">
            {skipped} empty {skipped === 1 ? "section" : "sections"} will be left out
          </span>
        )}
        <SaveControls state={saveState} className="w-44" />
        <Button disabled={!canDownload || downloading} onClick={downloadPdf}>
          <Download className="size-4" aria-hidden />
          {downloading ? "Generating…" : "Download PDF"}
        </Button>
      </div>
      {!canDownload && (
        <p className="mb-4 text-xs text-ink-3">
          To enable the PDF: add your business name, the client name, and content in at least one section.
        </p>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-danger-ink">{error}</p>}

      <section className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-lg font-bold">Details</h2>
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
          {profileName ? (
              <div className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
                Your business
                <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-sm border border-border bg-lavender-soft px-3 text-sm font-medium text-ink">
                  <span className="truncate">{profileName}</span>
                  <Link href="/settings" className="shrink-0 text-xs font-semibold text-link hover:text-link-hover hover:underline">Edit in Settings</Link>
                </div>
              </div>
            ) : (
                        <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Your business name
            <input className={`${inputClass} font-normal`} value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={120} placeholder="e.g. Sample Studio" />
          </label>
            )}
          <ClientPicker
            clients={clients}
            clientId={clientId}
            clientName={clientName}
            placeholder="e.g. Client Company"
            onChange={(c) => {
              setClientId(c.clientId);
              setClientName(c.clientName);
            }}
          />
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Proposal title
            <input className={`${inputClass} font-normal`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. E-commerce redesign" />
          </label>
        </div>
      </section>

      {tab === "edit" && ai && (
        <AiPanel
          status={ai}
          title="Draft with AI"
          help="Describe the project and we will write the empty sections. Pricing, payment and legal sections are always left to you."
          buttonLabel="Draft empty sections"
          endpoint="/api/ai/proposal"
          buildBody={(brief) => ({ brief, sections: sections.map(({ id, heading, body }) => ({ id, heading, body })) })}
          onResult={(data) => {
            const { sections: next, filledIds } = applyDraft(latest.current, (data.bodies ?? {}) as Record<string, string>);
            setSections(next);
            setAiIds((ids) => new Set([...ids, ...filledIds]));
            const dropped = Number(data.droppedForPrices ?? 0);
            const parts = [filledIds.length > 0 ? `Filled ${filledIds.length} ${filledIds.length === 1 ? "section" : "sections"}. Read each one and edit it before you send. Pricing, payment and legal sections are left for you.` : "Nothing new was filled in. Try adding more detail to the description."];
            if (dropped > 0) parts.push(`${dropped} ${dropped === 1 ? "section was" : "sections were"} left empty because the draft mentioned a price.`);
            return { notice: parts.join(" ") };
          }}
        />
      )}

      {tab === "preview" ? (
        <ProposalPreview businessName={businessName} clientName={clientName} title={title} sections={sections} />
      ) : (
        <div className="grid gap-4">
          <p className="text-xs text-ink-3">
            Plain text. Leave a blank line between paragraphs. Start a line with “- ” for a bullet list.
          </p>
          {sections.map((s, i) => (
            <section key={s.id} className="rounded-lg border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`Heading of section ${i + 1}`}
                  className={`${inputClass} min-w-0 basis-full font-display text-base font-bold sm:flex-1 sm:basis-0`}
                  value={s.heading}
                  maxLength={LIMITS.heading}
                  onChange={(e) => patch(s.id, { heading: e.target.value })}
                />
                <Button size="sm" variant="ghost" aria-label="Move section up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ChevronUp className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label="Move section down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}>
                  <ChevronDown className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label="Remove section" onClick={() => remove(s.id)}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
              {aiIds.has(s.id) && (
                <p className="mt-3 inline-flex rounded-full bg-lavender px-2.5 py-0.5 text-[11px] font-semibold text-indigo">
                  AI draft: read and edit before sending
                </p>
              )}
              <textarea
                aria-label={`Content of ${s.heading || `section ${i + 1}`}`}
                className="mt-3 min-h-28 w-full rounded-sm border border-border bg-surface px-3 py-2.5 text-sm leading-relaxed placeholder:text-ink-3"
                value={s.body}
                maxLength={LIMITS.body}
                placeholder={s.hint}
                onChange={(e) => patch(s.id, { body: e.target.value })}
              />
              <div className="mt-1 text-right text-[11px] text-ink-3 num">
                {s.body.length.toLocaleString("en-IN")} / {LIMITS.body.toLocaleString("en-IN")}
              </div>
            </section>
          ))}
          <div>
            <Button variant="secondary" size="sm" onClick={add} disabled={sections.length >= LIMITS.sections}>
              <Plus className="size-4" aria-hidden /> Add section
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
