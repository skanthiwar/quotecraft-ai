import {
  FileCheck2,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  ReceiptIndianRupee,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** A shorter label for the phone tab bar, where seven tabs share a narrow screen. */
  shortLabel?: string;
  icon: LucideIcon;
}

// Single source of truth for navigation (sidebar + mobile bar).
// Billing is added later, when subscriptions exist.
export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Overview", shortLabel: "Home", icon: LayoutDashboard },
  { href: "/proposals", label: "Proposals", icon: FileText },
  { href: "/quotations", label: "Quotations", shortLabel: "Quotes", icon: ReceiptIndianRupee },
  { href: "/invoices", label: "Invoices", icon: FileCheck2 },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/templates", label: "Templates", shortLabel: "Templates", icon: LayoutTemplate },
  { href: "/settings", label: "Settings", icon: Settings },
];
