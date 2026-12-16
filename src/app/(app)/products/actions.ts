"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logActivity } from "@/lib/activity";
import { PRODUCT_IMAGES_BUCKET } from "@/lib/storage";

export interface ActionResult {
  error?: string;
  id?: string;
}

interface VariantInput {
  size?: string | null;
  sku?: string | null;
  barcode?: string | null;
}

function parsePrice(v: FormDataEntryValue | null): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseTags(v: FormDataEntryValue | null): string[] {
  const raw = String(v ?? "");
  return Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

function parseVariants(v: FormDataEntryValue | null): VariantInput[] {
  if (!v) return [{ size: null, sku: null, barcode: null }];
  try {
    const parsed = JSON.parse(String(v)) as VariantInput[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [{ size: null, sku: null, barcode: null }];
    return parsed.map((x) => ({
      size: x.size?.trim() || null,
      sku: x.sku?.trim() || null,
      barcode: x.barcode?.trim() || null,
    }));
  } catch {
    return [{ size: null, sku: null, barcode: null }];
  }
}

async function resolveCategoryLabel(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tags: string[]
): Promise<string | null> {
  if (!tags || tags.length === 0) return null;
  const { data } = await supabase.from("categories").select("name, tag_rules");
  if (!data) return null;
  const tagSet = new Set(tags);
  const names = data
    .filter((c) => (c.tag_rules as string[]).some((t) => tagSet.has(t)))
    .map((c) => c.name as string);
  return names.length > 0 ? names.join(", ") : null;
}

/**
 * Of the request_items rows given, only the ones sitting in a still-open
 * (draft) version should ever be touched -- a locked/submitted request's
 * snapshot must stay exactly as it was when it was locked.
 */
async function filterToDraftItems<T extends { id: string; request_version_id: string }>(
  supabase: Awaited<ReturnType<typeof createClient>>,
  candidates: T[]
): Promise<string[]> {
  if (candidates.length === 0) return [];
  const versionIds = [...new Set(candidates.map((c) => c.request_version_id))];
  const { data: draftVersions } = await supabase
    .from("request_versions")
    .select("id")
    .in("id", versionIds)
    .eq("status", "draft");
  const draftVersionIds = new Set((draftVersions ?? []).map((v) => v.id as string));
  return candidates.filter((c) => draftVersionIds.has(c.request_version_id)).map((c) => c.id);
}

async function logPriceChange(
  supabase: Awaited<ReturnType<typeof createClient>>,
  productId: string,
  price: number,
  userId: string
) {
  await supabase.from("product_price_history").insert({
    product_id: productId,
    purchase_price: price,
    source: "manual",
    changed_by: userId,
  });
}

export async function createProduct(formData: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Няма активна сесия." };

  const name = String(formData.get("name") ?? "").trim();
  const brand = String(formData.get("brand") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  const tags = parseTags(formData.get("tags"));
  const purchasePrice = parsePrice(formData.get("purchase_price"));
  const salePriceEur = parsePrice(formData.get("sale_price_eur"));
  const variants = parseVariants(formData.get("variants_json"));
  const images = formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);

  if (!name) return { error: "Името е задължително." };

  const { data: product, error: productError } = await supabase
    .from("products")
    .insert({
      name,
      brand,
      note,
      tags,
      purchase_price: purchasePrice,
      sale_price_eur: salePriceEur,
      source: "manual",
      created_by: user.id,
    })
    .select("id")
    .single();

  if (productError || !product) {
    return { error: productError?.message ?? "Грешка при създаване на продукта." };
  }

  const { error: variantError } = await supabase.from("product_variants").insert(
    variants.map((v) => ({
      product_id: product.id,
      size: v.size,
      sku: v.sku,
      barcode: v.barcode,
    }))
  );

  if (variantError) {
    await supabase.from("products").delete().eq("id", product.id);
    return {
      error:
        variantError.code === "23505"
          ? "Вече съществува продукт с този SKU или Barcode."
          : variantError.message,
    };
  }

  for (let i = 0; i < images.length; i++) {
    const file = images[i];
    const ext = file.name.split(".").pop() || "jpg";
    const path = `products/${product.id}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(path, file, { contentType: file.type || "image/jpeg" });

    if (!uploadError) {
      await supabase.from("product_images").insert({
        product_id: product.id,
        storage_path: path,
        is_primary: i === 0,
        sort_order: i,
      });
    }
  }

  if (purchasePrice != null) {
    await logPriceChange(supabase, product.id, purchasePrice, user.id);
  }

  await logActivity(supabase, {
    entity_type: "product",
    entity_id: product.id,
    action: "create",
    new_value: name,
  });

  revalidatePath("/products");
  return { id: product.id };
}

export async function updateProduct(productId: string, formData: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const name = String(formData.get("name") ?? "").trim();
  const brand = String(formData.get("brand") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  const tags = parseTags(formData.get("tags"));
  const purchasePrice = parsePrice(formData.get("purchase_price"));
  const salePriceEur = parsePrice(formData.get("sale_price_eur"));

  if (!name) return { error: "Името е задължително." };

  const { data: before } = await supabase
    .from("products")
    .select("purchase_price")
    .eq("id", productId)
    .single();

  const { error } = await supabase
    .from("products")
    .update({ name, brand, note, tags, purchase_price: purchasePrice, sale_price_eur: salePriceEur })
    .eq("id", productId);

  if (error) return { error: error.message };

  // Propagate name/brand/category into request rows that still show this
  // product but haven't been locked into a submitted request yet -- locked
  // versions keep their historical snapshot untouched.
  const { data: nameCandidates } = await supabase
    .from("request_items")
    .select("id, request_version_id")
    .eq("product_id", productId);
  if (nameCandidates && nameCandidates.length > 0) {
    const updatableIds = await filterToDraftItems(supabase, nameCandidates);
    if (updatableIds.length > 0) {
      const categoryName = await resolveCategoryLabel(supabase, tags);
      await supabase
        .from("request_items")
        .update({ product_name: name, brand, category_name: categoryName })
        .in("id", updatableIds);
    }
  }

  const images = formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  if (images.length > 0) {
    const { count } = await supabase
      .from("product_images")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId);
    const startIndex = count ?? 0;
    let uploadedAny = false;
    for (let i = 0; i < images.length; i++) {
      const file = images[i];
      const ext = file.name.split(".").pop() || "jpg";
      const path = `products/${productId}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .upload(path, file, { contentType: file.type || "image/jpeg" });
      if (!uploadError) {
        await supabase.from("product_images").insert({
          product_id: productId,
          storage_path: path,
          is_primary: startIndex === 0 && i === 0,
          sort_order: startIndex + i,
        });
        uploadedAny = true;
      }
    }

    // This product had no photo before -- any request snapshots taken back
    // then (image_path left null) should pick up the new photo instead of
    // staying blank forever. Only draft-version items are eligible: locked
    // versions are immutable, and scoping to draft ones upfront avoids the
    // whole update being rejected by that guard for the rows that aren't.
    if (startIndex === 0 && uploadedAny) {
      const { data: primaryImage } = await supabase
        .from("product_images")
        .select("storage_path")
        .eq("product_id", productId)
        .eq("is_primary", true)
        .maybeSingle();

      if (primaryImage) {
        const { data: candidates } = await supabase
          .from("request_items")
          .select("id, request_version_id")
          .eq("product_id", productId)
          .is("image_path", null);

        if (candidates && candidates.length > 0) {
          const updatableIds = await filterToDraftItems(supabase, candidates);

          if (updatableIds.length > 0) {
            await supabase
              .from("request_items")
              .update({ image_path: primaryImage.storage_path })
              .in("id", updatableIds);
          }
        }
      }
    }
  }

  if (user && purchasePrice != null && purchasePrice !== before?.purchase_price) {
    await logPriceChange(supabase, productId, purchasePrice, user.id);
  }

  await logActivity(supabase, {
    entity_type: "product",
    entity_id: productId,
    action: "update",
    new_value: name,
  });

  revalidatePath("/products");
  return { id: productId };
}

export async function deleteProduct(productId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: before } = await supabase.from("products").select("name").eq("id", productId).single();
  const { error } = await supabase.from("products").delete().eq("id", productId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "product",
    entity_id: productId,
    action: "delete",
    old_value: before?.name ?? null,
  });

  revalidatePath("/products");
  return {};
}

export async function deleteProducts(productIds: string[]): Promise<ActionResult> {
  if (productIds.length === 0) return {};
  const supabase = await createClient();
  const { error } = await supabase.from("products").delete().in("id", productIds);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "product",
    action: "delete",
    new_value: `${productIds.length} продукта (bulk)`,
  });

  revalidatePath("/products");
  return {};
}

export async function addVariant(productId: string, variant: VariantInput): Promise<ActionResult> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("product_variants")
    .insert({
      product_id: productId,
      size: variant.size || null,
      sku: variant.sku || null,
      barcode: variant.barcode || null,
    })
    .select("id")
    .single();

  if (error) {
    return {
      error: error.code === "23505" ? "SKU или Barcode вече се използва." : error.message,
    };
  }

  revalidatePath("/products");
  return { id: data.id };
}

export async function updateVariant(variantId: string, variant: VariantInput): Promise<ActionResult> {
  const supabase = await createClient();

  const patch = {
    size: variant.size || null,
    sku: variant.sku || null,
    barcode: variant.barcode || null,
  };

  const { error } = await supabase.from("product_variants").update(patch).eq("id", variantId);

  if (error) {
    return {
      error: error.code === "23505" ? "SKU или Barcode вече се използва." : error.message,
    };
  }

  // Propagate size/SKU/barcode into request rows that still show this
  // variant but haven't been locked into a submitted request yet.
  const { data: candidates } = await supabase
    .from("request_items")
    .select("id, request_version_id")
    .eq("variant_id", variantId);
  if (candidates && candidates.length > 0) {
    const updatableIds = await filterToDraftItems(supabase, candidates);
    if (updatableIds.length > 0) {
      await supabase.from("request_items").update(patch).in("id", updatableIds);
    }
  }

  revalidatePath("/products");
  return {};
}

export async function deleteVariant(variantId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("product_variants").delete().eq("id", variantId);
  if (error) return { error: error.message };
  revalidatePath("/products");
  return {};
}

export async function deleteImage(imageId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: img } = await supabase
    .from("product_images")
    .select("storage_path, product_id, is_primary")
    .eq("id", imageId)
    .single();

  const { error } = await supabase.from("product_images").delete().eq("id", imageId);
  if (error) return { error: error.message };

  if (img?.storage_path) {
    await supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([img.storage_path]);
  }

  if (img?.is_primary) {
    const { data: next } = await supabase
      .from("product_images")
      .select("id")
      .eq("product_id", img.product_id)
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (next) {
      await supabase.from("product_images").update({ is_primary: true }).eq("id", next.id);
    }
  }

  revalidatePath("/products");
  return {};
}

export async function setPrimaryImage(imageId: string, productId: string): Promise<ActionResult> {
  const supabase = await createClient();
  await supabase.from("product_images").update({ is_primary: false }).eq("product_id", productId);
  const { error } = await supabase.from("product_images").update({ is_primary: true }).eq("id", imageId);
  if (error) return { error: error.message };
  revalidatePath("/products");
  return {};
}

export async function getPriceHistory(productId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("product_price_history")
    .select("*")
    .eq("product_id", productId)
    .order("created_at", { ascending: true });
  return data ?? [];
}
