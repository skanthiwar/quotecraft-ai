"use client";

import { useState } from "react";
import { roleLabels } from "@/lib/auth/permissions";
import type { WorkspaceRole } from "@/db/schema/workspace";

/** Shown only when the person belongs to more than one workspace. Switching sets a cookie that the server re-checks on every request. */
export function WorkspaceSwitcher({ current, workspaces }: { current: string; workspaces: { id: string; name: string; role: WorkspaceRole }[] }) {
  const [busy, setBusy] = useState(false);
  async function pick(id: string) {
    if (id === current) return;
    setBusy(true);
    try {
      const res = await fetch("/api/workspace/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId: id }) });
      // A full page load on purpose: the server must see the new workspace cookie on the very next request.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (res.ok) window.location.assign("/dashboard");
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="grid min-w-0 max-w-44 gap-0.5 text-[10px] font-semibold text-ink-3">
      <span className="sr-only sm:not-sr-only">Workspace</span>
      <select
        aria-label="Workspace"
        value={current}
        disabled={busy}
        onChange={(e) => pick(e.target.value)}
        className="h-8 w-full min-w-0 truncate rounded-sm border border-border bg-surface px-2 text-xs font-medium text-ink"
      >
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>{w.name} ({roleLabels[w.role]})</option>
        ))}
      </select>
    </label>
  );
}
