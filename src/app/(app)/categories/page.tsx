import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { matchedCategories } from "@/lib/categories";
import { CategoriesClient } from "./categories-client";
import type { Category } from "@/lib/supabase/types";

export default async function CategoriesPage() {
  const supabase = await createClient();
  const profile = await getCurrentProfile();

  const [{ data: categories }, { data: productTags }] = await Promise.all([
    supabase.from("categories").select("*").order("name", { ascending: true }),
    supabase.from("products").select("tags"),
  ]);

  const allCategories = (categories as Category[]) ?? [];
  const counts = new Map<string, number>();
  for (const row of productTags ?? []) {
    for (const c of matchedCategories((row.tags as string[]) ?? [], allCategories)) {
      counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
    }
  }

  const visibleCategories = allCategories.filter((c) => (counts.get(c.id) ?? 0) > 0);

  return (
    <CategoriesClient
      categories={profile?.role === "admin" ? allCategories : visibleCategories}
      productCounts={Object.fromEntries(counts)}
      isAdmin={profile?.role === "admin"}
    />
  );
}
