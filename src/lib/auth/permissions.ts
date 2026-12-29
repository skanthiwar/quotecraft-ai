import type { WorkspaceRole } from "@/db/schema/workspace";

/**
 * Who may do what inside a workspace. This one table is the rule: every API route names the action it needs
 * and a test fails if one does not. Hiding a button is only a convenience; the server check is the security.
 *
 *  view        read documents, clients, expenses and reports; download PDFs and CSV files
 *  write       create and edit documents, clients, templates and expenses; change status; record payments; send and share
 *  delete      delete drafts, quotations, proposals, clients, templates, expenses and payments (numbered invoices are never deleted)
 *  automation  repeating invoices, automatic reminders, scheduled sends
 *  settings    business profile, logo, document numbering
 *  activity    the activity log
 *  team        invite, change the role of, and remove members (limited further by who they are acting on)
 *  gateway     the owner's Razorpay keys and online payments set-up
 *  digest      the owner's daily email summary
 *  billing     plan and subscription
 *  data_export download everything, delete the account
 *  ownership   offer the workspace to another member (accepting is the other person's own choice and needs only "view")
 */
export const actions = ["view", "write", "delete", "automation", "settings", "activity", "team", "gateway", "digest", "billing", "data_export", "ownership"] as const;
export type Action = (typeof actions)[number];

const ALL: readonly Action[] = actions;
const OWNER_ONLY: readonly Action[] = ["gateway", "digest", "billing", "data_export", "ownership"];

export const PERMISSIONS: Record<WorkspaceRole, readonly Action[]> = {
  owner: ALL,
  admin: ALL.filter((a) => !OWNER_ONLY.includes(a)),
  member: ["view", "write"],
  accountant: ["view"],
};

export const roleLabels: Record<WorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  accountant: "Accountant",
};

export const roleDescriptions: Record<WorkspaceRole, string> = {
  owner: "Everything, including billing and deleting the account.",
  admin: "Everything except billing, online payment keys and deleting the account.",
  member: "Creates and edits documents, clients and expenses. No settings, no deleting.",
  accountant: "Read-only: documents, expenses and every report, with downloads.",
};

export function can(role: WorkspaceRole | undefined | null, action: Action): boolean {
  if (!role) return false; // anything unexpected is a "no"
  return PERMISSIONS[role]?.includes(action) ?? false;
}

/** For API routes: a ready-made 403, or null when the role may do it. */
export function denyUnless(session: { role: WorkspaceRole }, action: Action): Response | null {
  if (can(session.role, action)) return null;
  return Response.json({ error: "Your role does not allow this. Ask the owner of the workspace if you need access." }, { status: 403 });
}

/** Whether `actor` may manage (change the role of or remove) someone who currently has `target`. Never the owner, never yourself here. */
export function canManage(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  if (target === "owner") return false;
  if (actor === "owner") return true;
  if (actor === "admin") return target === "member" || target === "accountant";
  return false;
}

/** The roles `actor` may hand out (invite as, or change someone to). The owner role is never handed out. */
export function assignableRoles(actor: WorkspaceRole): readonly Exclude<WorkspaceRole, "owner">[] {
  if (actor === "owner") return ["admin", "member", "accountant"];
  if (actor === "admin") return ["member", "accountant"];
  return [];
}
