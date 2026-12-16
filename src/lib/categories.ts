import type { Category } from "./supabase/types";

export function matchedCategories(tags: string[], categories: Category[]): Category[] {
  if (tags.length === 0) return [];
  const tagSet = new Set(tags);
  return categories.filter((c) => c.tag_rules.some((t) => tagSet.has(t)));
}

export function matchedCategoryNames(tags: string[], categories: Category[]): string[] {
  return matchedCategories(tags, categories).map((c) => c.name);
}
