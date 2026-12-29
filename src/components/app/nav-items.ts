import {
  FileCheck2,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  ReceiptIndianRupee,
  Settings,
  WalletCards,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { WorkspaceRole } from "@/db/schema/workspace";

export interface NavItem {
  href: string;
  label: string;
  /** A shorter label for the phone tab bar, where seven tabs share a narrow screen. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Left out of the phone tab bar, where eight tabs would not fit at 320px. Reached from the Overview card and the Invoices page. */
  desktopOnly?: boolean;
}

// Single source of truth for navigation (sidebar + mobile bar).
// Billing is added later, when subscriptions exist.
export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Overview", shortLabel: "Home", icon: LayoutDashboard },
  { href: "/proposals", label: "Proposals", icon: FileText },
  { href: "/quotations", label: "Quotations", shortLabel: "Quotes", icon: ReceiptIndianRupee },
  { href: "/invoices", label: "Invoices", icon: FileCheck2 },
  { href: "/expenses", label: "Expenses", icon: WalletCards, desktopOnly: true },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/templates", label: "Templates", shortLabel: "Templates", icon: LayoutTemplate },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Which links a role sees. Strings only, so a server component can hand them to the client-side menus. An accountant has no use for proposals or templates. */
export function allowedNavHrefs(role: WorkspaceRole): string[] {
  const hidden = role === "accountant" ? ["/proposals", "/templates"] : [];
  return navItems.map((n) => n.href).filter((h) => !hidden.includes(h));
}
