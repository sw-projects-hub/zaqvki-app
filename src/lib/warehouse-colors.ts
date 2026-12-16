export interface WarehouseColor {
  key: string;
  label: string;
  swatch: string;
  row: string;
  header: string;
  text: string;
  dot: string;
}

export const WAREHOUSE_COLORS: WarehouseColor[] = [
  {
    key: "sky",
    label: "Синьо",
    swatch: "bg-sky-500",
    row: "bg-sky-50 dark:bg-sky-950/30",
    header: "bg-sky-100 dark:bg-sky-950/50",
    text: "text-sky-900 dark:text-sky-200",
    dot: "bg-sky-500",
  },
  {
    key: "amber",
    label: "Жълто",
    swatch: "bg-amber-500",
    row: "bg-amber-50 dark:bg-amber-950/30",
    header: "bg-amber-100 dark:bg-amber-950/50",
    text: "text-amber-900 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  {
    key: "emerald",
    label: "Зелено",
    swatch: "bg-emerald-500",
    row: "bg-emerald-50 dark:bg-emerald-950/30",
    header: "bg-emerald-100 dark:bg-emerald-950/50",
    text: "text-emerald-900 dark:text-emerald-200",
    dot: "bg-emerald-500",
  },
  {
    key: "violet",
    label: "Лилаво",
    swatch: "bg-violet-500",
    row: "bg-violet-50 dark:bg-violet-950/30",
    header: "bg-violet-100 dark:bg-violet-950/50",
    text: "text-violet-900 dark:text-violet-200",
    dot: "bg-violet-500",
  },
  {
    key: "rose",
    label: "Розово",
    swatch: "bg-rose-500",
    row: "bg-rose-50 dark:bg-rose-950/30",
    header: "bg-rose-100 dark:bg-rose-950/50",
    text: "text-rose-900 dark:text-rose-200",
    dot: "bg-rose-500",
  },
  {
    key: "teal",
    label: "Тюркоаз",
    swatch: "bg-teal-500",
    row: "bg-teal-50 dark:bg-teal-950/30",
    header: "bg-teal-100 dark:bg-teal-950/50",
    text: "text-teal-900 dark:text-teal-200",
    dot: "bg-teal-500",
  },
  {
    key: "orange",
    label: "Оранжево",
    swatch: "bg-orange-500",
    row: "bg-orange-50 dark:bg-orange-950/30",
    header: "bg-orange-100 dark:bg-orange-950/50",
    text: "text-orange-900 dark:text-orange-200",
    dot: "bg-orange-500",
  },
  {
    key: "slate",
    label: "Сиво",
    swatch: "bg-slate-500",
    row: "bg-slate-50 dark:bg-slate-800/40",
    header: "bg-slate-200 dark:bg-slate-800/70",
    text: "text-slate-900 dark:text-slate-200",
    dot: "bg-slate-500",
  },
];

export function warehouseColorByKey(key: string | null | undefined): WarehouseColor | null {
  if (!key) return null;
  return WAREHOUSE_COLORS.find((c) => c.key === key) ?? null;
}

// Deterministic fallback for warehouses without an explicit color choice
// (or legacy items with no warehouse_id to look up), so the same name always
// lands on the same color instead of one picked by insertion order.
export function warehouseColorFallback(name: string | null): WarehouseColor | null {
  if (!name) return null;
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return WAREHOUSE_COLORS[hash % WAREHOUSE_COLORS.length];
}
