import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { matchedCategories } from "@/lib/categories";
import { ProductsClient } from "./products-client";
import type { Category, ProductCatalogRow } from "@/lib/supabase/types";

export default async function ProductsPage() {
  const supabase = await createClient();
  const profile = await getCurrentProfile();

  const [{ data: categories }, { data: products }, { data: allProductsMeta }] = await Promise.all([
    supabase.from("categories").select("*").order("name"),
    supabase
      .from("product_catalog")
      .select("*")
      .order("created_at", { ascending: false })
      .range(0, 39),
    // Lightweight, catalog-wide columns only -- used to build the brand/category
    // filter lists so they cover every product, not just the first loaded page.
    supabase.from("products").select("brand, tags"),
  ]);

  const brands = Array.from(
    new Set(
      (allProductsMeta ?? [])
        .map((p) => p.brand as string | null)
        .filter((b): b is string => !!b)
    )
  ).sort();

  const allCategories = (categories as Category[]) ?? [];
  const nonEmptyIds = new Set<string>();
  for (const row of allProductsMeta ?? []) {
    for (const c of matchedCategories((row.tags as string[]) ?? [], allCategories)) {
      nonEmptyIds.add(c.id);
    }
  }
  const categoriesWithProducts = allCategories.filter((c) => nonEmptyIds.has(c.id));

  return (
    <ProductsClient
      initialProducts={(products as ProductCatalogRow[]) ?? []}
      categories={categoriesWithProducts}
      initialBrands={brands}
      isAdmin={profile?.role === "admin"}
    />
  );
}
