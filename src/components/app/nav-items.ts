import {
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
  icon: LucideIcon;
}

// Single source of truth for navigation (sidebar + mobile bar).
// Billing is added later, when subscriptions exist.
export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/proposals", label: "Proposals", icon: FileText },
  { href: "/quotations", label: "Quotations", icon: ReceiptIndianRupee },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/settings", label: "Settings", icon: Settings },
];
