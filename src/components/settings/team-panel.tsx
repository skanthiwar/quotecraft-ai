"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import type { WorkspaceRole } from "@/db/schema/workspace";
import { assignableRoles, canManage, roleDescriptions, roleLabels } from "@/lib/auth/permissions";
import { handoverConsequences, receiveConsequences } from "@/lib/team/ownership-text";

export interface TeamMemberView {
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
}
/** The workspace offered to someone, waiting for their answer. */
export interface OwnershipOfferView {
  fromName: string;
  toUserId: string;
  toName: string;
  expiresLabel: string;
}
export interface TeamInviteView {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresLabel: string;
}

/** Who is in the workspace, and (for the owner and admins) invite, change roles and remove. The server checks every action again. */
export function TeamPanel({
  workspaceName,
  myUserId,
  myRole,
  members,
  invites,
  maxMembers,
  canManageTeam,
  offer = null,
  handoverBlockedReason = null,
}: {
  workspaceName: string;
  myUserId: string;
  myRole: WorkspaceRole;
  members: TeamMemberView[];
  invites: TeamInviteView[];
  maxMembers: number;
  canManageTeam: boolean;
  /** The open offer to hand the workspace over, if any. */
  offer?: OwnershipOfferView | null;
  /** Why the owner cannot hand over right now (a paid subscription), or null. */
  handoverBlockedReason?: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const options = assignableRoles(myRole);
  const [role, setRole] = useState<string>(options.includes("member") ? "member" : (options[0] ?? "member"));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [handing, setHanding] = useState(false);
  const [handTo, setHandTo] = useState("");
  const [handName, setHandName] = useState("");

  async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: { error?: string; link?: string; emailSent?: boolean } | null }> {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, data };
    } catch {
      return { ok: false, data: { error: "Network problem. Please try again." } };
    } finally {
      setBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setLink(null);
    const r = await call("/api/team/invites", "POST", { email, role });
    if (r.data?.link) setLink(r.data.link);
    if (!r.ok && !r.data?.link) return setStatus({ kind: "error", text: r.data?.error ?? "Could not send the invitation." });
    setStatus(r.data?.link ? { kind: "error", text: r.data.error ?? "" } : { kind: "ok", text: `Invitation sent to ${email.trim()}.` });
    setEmail("");
    router.refresh();
  }

  async function changeRole(userId: string, next: string) {
    const r = await call(`/api/team/members/${userId}`, "PUT", { role: next });
    setStatus(r.ok ? { kind: "ok", text: "Role changed." } : { kind: "error", text: r.data?.error ?? "Could not change the role." });
    router.refresh();
  }
  async function remove(userId: string) {
    const r = await call(`/api/team/members/${userId}`, "DELETE");
    setConfirmRemove(null);
    setStatus(r.ok ? { kind: "ok", text: "Removed. They lose access straight away." } : { kind: "error", text: r.data?.error ?? "Could not remove them." });
    router.refresh();
  }
  async function cancel(id: string) {
    const r = await call(`/api/team/invites/${id}`, "DELETE");
    setStatus(r.ok ? { kind: "ok", text: "Invitation cancelled." } : { kind: "error", text: r.data?.error ?? "Could not cancel it." });
    router.refresh();
  }
  async function leave() {
    const r = await call("/api/team/leave", "POST");
    if (!r.ok) return setStatus({ kind: "error", text: r.data?.error ?? "Could not leave." });
    // A full page load on purpose: the server must see the changed membership and cookie.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/dashboard");
  }

  async function offerWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const r = await call("/api/team/ownership", "POST", { userId: handTo, confirmName: handName });
    if (!r.ok) return setStatus({ kind: "error", text: r.data?.error ?? "Could not send the offer." });
    setHanding(false);
    setHandTo("");
    setHandName("");
    setStatus({ kind: "ok", text: "Offer sent. Nothing changes until they accept it." });
    router.refresh();
  }
  async function cancelOffer() {
    const r = await call("/api/team/ownership", "DELETE");
    setStatus(r.ok ? { kind: "ok", text: "Offer cancelled." } : { kind: "error", text: r.data?.error ?? "Could not cancel the offer." });
    router.refresh();
  }
  async function respond(decision: "accept" | "decline") {
    const r = await call("/api/team/ownership/respond", "POST", { decision });
    if (!r.ok) {
      setStatus({ kind: "error", text: r.data?.error ?? "Could not send your answer." });
      return router.refresh();
    }
    // A full page load on purpose: the server must see the new role.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/settings");
  }

  const seatsUsed = members.length + invites.length;
  const candidates = members.filter((m) => m.userId !== myUserId);
  const nameMatches = handName.trim() === workspaceName.trim();

  return (
    <section aria-label="Team" className="mt-8 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">Team</h2>
      <p className="mt-1 text-xs text-ink-3">
        {workspaceName}. You are {{ owner: "the owner", admin: "an admin", member: "a member", accountant: "an accountant" }[myRole]}. {roleDescriptions[myRole]}
      </p>

      <ul className="mt-4 divide-y divide-border">
        {members.map((m) => {
          const manageable = canManageTeam && m.userId !== myUserId && canManage(myRole, m.role);
          return (
            <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.name}{m.userId === myUserId ? " (you)" : ""}</span>
                <span className="block truncate text-xs text-ink-3">{m.email}</span>
              </span>
              {manageable ? (
                <select
                  aria-label={`Role for ${m.name}`}
                  value={m.role}
                  disabled={busy}
                  onChange={(e) => changeRole(m.userId, e.target.value)}
                  style={{ width: "11rem", maxWidth: "100%" }}
                  className={`${inputClass} border-border font-normal`}
                >
                  {options.map((r) => (
                    <option key={r} value={r}>{roleLabels[r]}</option>
                  ))}
                </select>
              ) : (
                <span className="rounded-full bg-lavender px-2.5 py-1 text-xs font-semibold text-indigo-hover">{roleLabels[m.role]}</span>
              )}
              {manageable &&
                (confirmRemove === m.userId ? (
                  <span className="flex items-center gap-2">
                    <Button variant="dark" size="sm" disabled={busy} onClick={() => remove(m.userId)}>Remove</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>Cancel</Button>
                  </span>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(m.userId)}>Remove</Button>
                ))}
            </li>
          );
        })}
      </ul>

      {invites.length > 0 && (
        <>
          <h3 className="mt-5 text-sm font-bold">Waiting to accept</h3>
          <ul className="mt-2 divide-y divide-border">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{i.email}</span>
                  <span className="block text-xs text-ink-3">{roleLabels[i.role]} · link works until {i.expiresLabel}</span>
                </span>
                {canManageTeam && <Button variant="ghost" size="sm" disabled={busy} onClick={() => cancel(i.id)}>Cancel invitation</Button>}
              </li>
            ))}
          </ul>
        </>
      )}

      {canManageTeam && (
        <form onSubmit={invite} noValidate className="mt-5 grid gap-3 border-t border-border pt-5 min-[560px]:grid-cols-[minmax(0,1fr)_auto_auto] min-[560px]:items-end">
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
            Invite by email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} placeholder="name@example.com" autoComplete="off" className={`${inputClass} border-border font-normal`} />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Role
            <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputClass} border-border font-normal`}>
              {options.map((r) => (
                <option key={r} value={r}>{roleLabels[r]}</option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={busy || !email.trim() || seatsUsed >= maxMembers}>Send invitation</Button>
          <p className="text-xs text-ink-3 min-[560px]:col-span-3">
            {roleDescriptions[role as WorkspaceRole]} Up to {maxMembers} people, counting invitations that are waiting ({seatsUsed} used). The person must sign in or sign up with this exact email address.
          </p>
        </form>
      )}

      {offer && offer.toUserId === myUserId && (
        <div role="region" aria-label="Offer of ownership" className="mt-5 rounded-md border border-warning-ink/20 bg-warning-bg p-4">
          <h3 className="text-sm font-bold text-warning-ink">{offer.fromName} offers you ownership of {workspaceName}</h3>
          <p className="mt-1 text-xs text-warning-ink">Open until {offer.expiresLabel}. Nothing changes unless you accept. If you accept:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-warning-ink">
            {receiveConsequences.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={() => respond("accept")}>Accept ownership</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => respond("decline")}>Decline</Button>
          </div>
        </div>
      )}

      {myRole === "owner" && (
        <div className="mt-5 border-t border-border pt-5">
          <h3 className="text-sm font-bold">Hand over ownership</h3>
          {offer ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-sm text-ink-2">Waiting for {offer.toName} to answer. The offer is open until {offer.expiresLabel}. Nothing has changed yet.</p>
              <Button variant="ghost" size="sm" disabled={busy} onClick={cancelOffer}>Cancel offer</Button>
            </div>
          ) : handoverBlockedReason ? (
            <p className="mt-2 text-sm text-ink-2">{handoverBlockedReason}</p>
          ) : candidates.length === 0 ? (
            <p className="mt-2 text-xs text-ink-3">To hand this workspace to someone, first invite them and let them join as a member or admin. Then you can offer it here.</p>
          ) : !handing ? (
            <>
              <p className="mt-1 text-xs text-ink-3">Offer this workspace to a person who is already in it. They have to accept before anything changes.</p>
              <div className="mt-3">
                <Button variant="secondary" size="sm" onClick={() => setHanding(true)}>Hand over ownership…</Button>
              </div>
            </>
          ) : (
            <form onSubmit={offerWorkspace} noValidate className="mt-3 grid gap-3">
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
                Who should own it
                <select value={handTo} onChange={(e) => setHandTo(e.target.value)} className={`${inputClass} border-border font-normal`}>
                  <option value="">Choose a person</option>
                  {candidates.map((c) => (
                    <option key={c.userId} value={c.userId}>{c.name} ({roleLabels[c.role]})</option>
                  ))}
                </select>
              </label>
              <div>
                <p className="text-xs font-semibold text-ink-2">If they accept:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-ink-2">
                  {handoverConsequences.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
                Type the workspace name to confirm: <span className="break-words font-bold text-ink">{workspaceName}</span>
                <input value={handName} onChange={(e) => setHandName(e.target.value)} maxLength={200} autoComplete="off" className={`${inputClass} border-border font-normal`} />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={busy || !handTo || !nameMatches}>Send the offer</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setHanding(false)}>Cancel</Button>
              </div>
            </form>
          )}
        </div>
      )}

      {link && (
        <p className="mt-3 break-all rounded-sm border border-border bg-lavender-soft p-3 text-xs text-ink-2">
          Send this link yourself: <span className="font-mono">{link}</span>
        </p>
      )}
      {status && status.text && (
        <p role="status" className={`mt-3 text-sm font-medium ${status.kind === "ok" ? "text-success" : "text-danger"}`}>{status.text}</p>
      )}

      {myRole !== "owner" && (
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          {confirmLeave ? (
            <>
              <span className="text-xs text-ink-2">You will lose access to this workspace. Your own workspace is not affected.</span>
              <Button variant="dark" size="sm" disabled={busy} onClick={leave}>Leave workspace</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmLeave(false)}>Cancel</Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirmLeave(true)}>Leave this workspace</Button>
          )}
        </div>
      )}
    </section>
  );
}
