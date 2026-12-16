import { CATEGORY_ICONS, categoryIconKey } from "@/lib/category-icon-data";
import { cn } from "@/lib/utils";

// Line icon for a product category (picked by keywords in the category name).
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4 shrink-0", className)}
      // Static, trusted markup from category-icon-data.ts (no user input).
      dangerouslySetInnerHTML={{ __html: CATEGORY_ICONS[categoryIconKey(name)] }}
    />
  );
}
