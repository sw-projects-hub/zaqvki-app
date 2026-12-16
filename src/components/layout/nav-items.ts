import type { LucideIcon } from "lucide-react";
import { LayoutDashboard, Package, Tags, ClipboardList, Users, Warehouse, Settings } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Табло", icon: LayoutDashboard },
  { href: "/products", label: "Продукти", icon: Package },
  { href: "/categories", label: "Категории", icon: Tags },
  { href: "/requests", label: "Заявки", icon: ClipboardList },
  { href: "/inventory", label: "Наличности", icon: Warehouse, adminOnly: true },
  { href: "/users", label: "Потребители", icon: Users, adminOnly: true },
  { href: "/settings", label: "Настройки", icon: Settings, adminOnly: true },
];
