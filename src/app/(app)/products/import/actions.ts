"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logActivity } from "@/lib/activity";
import { PRODUCT_IMAGES_BUCKET } from "@/lib/storage";
import type { ParsedProductGroup } from "./parse";

export interface SkippedEntry {
  name: string;
  reason: string;
}

export interface CommitResult {
  error?: string;
  created: number;
  skipped: number;
  imagesFailed: number;
  skippedDetails: SkippedEntry[];
}

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/** Runs async tasks with a bounded number in flight at once. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

interface GroupResult {
  created: boolean;
  skipped: boolean;
  imagesFailed: number;
  name: string;
  reason?: string;
}

async function processGroup(
  supabase: SupabaseServerClient,
  group: ParsedProductGroup,
  userId: string
): Promise<GroupResult> {
  const variants = group.variants.filter((v) => !v.missingSkuAndBarcode && (v.sku || v.barcode));

  // Re-check for duplicates server-side (skip if any variant SKU/Barcode already exists).
  const identifiers = variants.flatMap((v) => [v.sku, v.barcode]).filter(Boolean) as string[];
  let duplicateReason: string | null = null;
  if (identifiers.length > 0) {
    const { data: existingVariants } = await supabase
      .from("product_variants")
      .select("sku, barcode")
      .or(identifiers.map((id) => `sku.ilike.${id},barcode.ilike.${id}`).join(","));
    if (existingVariants && existingVariants.length > 0) {
      const match = existingVariants[0];
      duplicateReason = `Вариант със SKU „${match.sku ?? "—"}“ / Barcode „${match.barcode ?? "—"}“ вече съществува`;
    }
  }
  if (!duplicateReason) {
    const { data: existingProduct } = await supabase
      .from("products")
      .select("id")
      .ilike("name", group.name)
      .maybeSingle();
    if (existingProduct) duplicateReason = "Продукт със същото име вече съществува";
  }

  if (duplicateReason) {
    return { created: false, skipped: true, imagesFailed: 0, name: group.name, reason: duplicateReason };
  }

  const { data: product, error: productError } = await supabase
    .from("products")
    .insert({
      name: group.name,
      brand: group.brand,
      tags: group.tags,
      purchase_price: group.purchasePrice,
      note: group.note,
      source: "import",
      created_by: userId,
    })
    .select("id")
    .single();

  if (productError || !product) {
    return {
      created: false,
      skipped: true,
      imagesFailed: 0,
      name: group.name,
      reason: productError?.message ?? "Грешка при създаване на продукта",
    };
  }

  if (variants.length > 0) {
    await supabase.from("product_variants").insert(
      variants.map((v) => ({
        product_id: product.id,
        size: v.size,
        sku: v.sku,
        barcode: v.barcode,
      }))
    );
  }

  if (group.purchasePrice != null) {
    await supabase.from("product_price_history").insert({
      product_id: product.id,
      purchase_price: group.purchasePrice,
      source: "manual",
      changed_by: userId,
    });
  }

  // Download + upload every image for this product in parallel -- these are
  // independent network calls, no reason to serialize them.
  const imageOutcomes = await Promise.all(
    group.imageSrcs.map(async (src, i) => {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error("fetch failed");
        const blob = await res.arrayBuffer();
        const contentType = res.headers.get("content-type") || "image/jpeg";
        const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
        const path = `products/${product.id}/${crypto.randomUUID()}.${ext}`;

        const { error: uploadError } = await supabase.storage
          .from(PRODUCT_IMAGES_BUCKET)
          .upload(path, blob, { contentType });

        if (uploadError) throw uploadError;

        return { ok: true as const, path, i };
      } catch {
        return { ok: false as const };
      }
    })
  );

  const succeeded = imageOutcomes.filter((o) => o.ok) as { ok: true; path: string; i: number }[];
  if (succeeded.length > 0) {
    await supabase.from("product_images").insert(
      succeeded.map((o, idx) => ({
        product_id: product.id,
        storage_path: o.path,
        is_primary: idx === 0,
        sort_order: idx,
      }))
    );
  }
  const imagesFailed = imageOutcomes.length - succeeded.length;

  await logActivity(supabase, {
    entity_type: "product",
    entity_id: product.id,
    action: "create",
    new_value: `${group.name} (импорт от Shopify)`,
  });

  return { created: true, skipped: false, imagesFailed, name: group.name };
}

export async function commitShopifyImport(groups: ParsedProductGroup[]): Promise<CommitResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Няма активна сесия.", created: 0, skipped: 0, imagesFailed: 0, skippedDetails: [] };
  }

  // Bound concurrency so we don't fire off hundreds of simultaneous fetches
  // for large exports, while still running products (and their images) in
  // parallel instead of one network round-trip at a time.
  const results = await mapWithConcurrency(groups, 5, (group) => processGroup(supabase, group, user.id));

  const created = results.filter((r) => r.created).length;
  const skippedDetails = results
    .filter((r) => r.skipped)
    .map((r) => ({ name: r.name, reason: r.reason ?? "Пропуснат" }));
  const imagesFailed = results.reduce((sum, r) => sum + r.imagesFailed, 0);

  revalidatePath("/products");
  return { created, skipped: skippedDetails.length, imagesFailed, skippedDetails };
}
