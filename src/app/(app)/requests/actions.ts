"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logActivity, logActivityBatch } from "@/lib/activity";
import { requireAdminError } from "@/lib/auth";
import type { ProductCatalogRow, RequestItem, RequestTracking, VariantSummary } from "@/lib/supabase/types";

export interface ActionResult {
  error?: string;
  id?: string;
  duplicateNumber?: boolean;
}

interface NewItemRow {
  variant_id: string;
  product_id: string | null;
  product_name: string;
  brand: string | null;
  category_name: string | null;
  sku: string | null;
  barcode: string | null;
  size: string | null;
  image_path: string | null;
  quantity: number;
  unit_price: number;
  is_new?: boolean;
  warehouse_id: string;
  warehouse_name: string | null;
}

/** Looks up the given warehouses and returns their SKU/Barcode prefixes,
 * so every add-to-request entry point applies them the same way. */
async function resolveWarehouses(
  supabase: Awaited<ReturnType<typeof createClient>>,
  warehouseIds: string[]
): Promise<Map<string, { name: string; sku_prefix: string | null; barcode_prefix: string | null }>> {
  const ids = [...new Set(warehouseIds)];
  if (ids.length === 0) return new Map();
  const { data } = await supabase.from("warehouses").select("id, name, sku_prefix, barcode_prefix").in("id", ids);
  return new Map((data ?? []).map((w) => [w.id as string, w]));
}

function applyPrefix(base: string | null, prefix: string | null): string | null {
  if (!base) return base;
  return prefix ? `${prefix}${base}` : base;
}

/** The version's current highest product_number, plus one -- the number a
 * newly-added product should get. Numbers are assigned once and never
 * recomputed, so this is the only place that ever looks at the max. */
async function getNextProductNumber(
  supabase: Awaited<ReturnType<typeof createClient>>,
  versionId: string
): Promise<number> {
  const { data: maxRow } = await supabase
    .from("request_items")
    .select("product_number")
    .eq("request_version_id", versionId)
    .order("product_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (maxRow?.product_number ?? 0) + 1;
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
 * Adding a product that's already on the request should top up its quantity
 * rather than create a second row for the same variant.
 */
async function mergeItemsIntoVersion(
  supabase: Awaited<ReturnType<typeof createClient>>,
  versionId: string,
  rows: NewItemRow[]
): Promise<{ error?: string }> {
  const variantIds = rows.map((r) => r.variant_id);
  const { data: existingRows } = await supabase
    .from("request_items")
    .select("id, variant_id, warehouse_id, quantity")
    .eq("request_version_id", versionId)
    .in("variant_id", variantIds);

  // Keyed by variant + warehouse -- the same variant can now have one row
  // per warehouse, so a match must agree on both.
  const existingByKey = new Map(
    (existingRows ?? []).map((r) => [`${r.variant_id}:${r.warehouse_id}`, r])
  );

  const toInsert: Record<string, unknown>[] = [];
  const updates: { id: string; quantity: number }[] = [];
  const newRows: NewItemRow[] = [];

  for (const row of rows) {
    const existing = existingByKey.get(`${row.variant_id}:${row.warehouse_id}`);
    if (existing) {
      updates.push({ id: existing.id, quantity: existing.quantity + row.quantity });
    } else {
      newRows.push(row);
    }
  }

  if (newRows.length > 0) {
    // Product numbers are assigned once, here, and never touched again --
    // deleting a product later leaves a gap (48, 50) instead of shifting
    // every number after it. So a new product picks up where the version's
    // highest number left off, and every size/warehouse row of the same
    // new product shares that one number (grouped the same way the old
    // renumbering pass used to: product, else SKU, else barcode, else name).
    //
    // That grouping also has to look at rows already in the version, not
    // just this batch -- adding a product for Croatia today and coming
    // back next week to add it for Slovakia too must land on the SAME
    // number, not a fresh one (sku/barcode differ per warehouse prefix, but
    // product_id doesn't, so it's checked first, same priority as before).
    const { data: existingNumbered } = await supabase
      .from("request_items")
      .select("product_id, sku, barcode, product_name, product_number")
      .eq("request_version_id", versionId);
    const numberByGroupKey = new Map<string, number>();
    for (const r of existingNumbered ?? []) {
      const key = r.product_id ?? r.sku ?? r.barcode ?? r.product_name;
      if (!numberByGroupKey.has(key)) numberByGroupKey.set(key, r.product_number);
    }

    let nextNumber = await getNextProductNumber(supabase, versionId);

    for (const row of newRows) {
      const groupKey = row.product_id ?? row.sku ?? row.barcode ?? row.product_name;
      const existingNumber = numberByGroupKey.get(groupKey);
      const number = existingNumber ?? nextNumber;
      if (existingNumber === undefined) {
        numberByGroupKey.set(groupKey, number);
        nextNumber += 1;
      }
      toInsert.push({ request_version_id: versionId, product_number: number, ...row });
    }
  }

  if (toInsert.length > 0) {
    const { error } = await supabase.from("request_items").insert(toInsert);
    if (error) return { error: error.message };
  }

  for (const u of updates) {
    const { error } = await supabase.from("request_items").update({ quantity: u.quantity }).eq("id", u.id);
    if (error) return { error: error.message };
  }

  return {};
}

export async function getSuggestedRequestNumber(): Promise<number> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("requests")
    .select("request_number")
    .order("request_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.request_number ?? 0) + 1;
}

export async function createRequest(
  name: string,
  budget: number,
  requestNumber: number,
  force = false
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const trimmed = name.trim();
  if (!trimmed) return { error: "Името на заявката е задължително." };

  if (!Number.isFinite(requestNumber) || requestNumber <= 0) {
    return { error: "Невалиден номер на заявка." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Няма активна сесия." };

  if (!force) {
    const { data: existing } = await supabase
      .from("requests")
      .select("id")
      .eq("request_number", requestNumber)
      .maybeSingle();
    if (existing) return { duplicateNumber: true };
  }

  const { data: request, error: reqError } = await supabase
    .from("requests")
    .insert({ request_number: requestNumber, created_by: user.id })
    .select("id")
    .single();

  if (reqError || !request) return { error: reqError?.message ?? "Грешка при създаване." };

  await supabase.rpc("sync_requests_number_sequence");

  const { data: version, error: versionError } = await supabase
    .from("request_versions")
    .insert({
      request_id: request.id,
      version_number: 1,
      name: trimmed,
      budget: Number.isFinite(budget) ? budget : 0,
      status: "draft",
      created_by: user.id,
    })
    .select("id")
    .single();

  if (versionError || !version) {
    await supabase.from("requests").delete().eq("id", request.id);
    return { error: versionError?.message ?? "Грешка при създаване на версия." };
  }

  await logActivity(supabase, {
    entity_type: "request",
    entity_id: request.id,
    request_id: request.id,
    action: "create",
    new_value: trimmed,
  });

  revalidatePath("/requests");
  redirect(`/requests/${request.id}`);
}

export async function deleteRequest(requestId: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("requests")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user?.id ?? null })
    .eq("id", requestId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request",
    entity_id: requestId,
    request_id: requestId,
    action: "trash",
  });

  revalidatePath("/requests");
  revalidatePath("/requests/trash");
  revalidatePath("/dashboard");
  return {};
}

export async function restoreRequest(requestId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("requests")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", requestId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request",
    entity_id: requestId,
    request_id: requestId,
    action: "restore",
  });

  revalidatePath("/requests");
  revalidatePath("/requests/trash");
  revalidatePath("/dashboard");
  return {};
}

export async function permanentlyDeleteRequest(requestId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("requests").delete().eq("id", requestId);
  if (error) return { error: error.message };
  revalidatePath("/requests/trash");
  return {};
}

export async function archiveRequests(requestIds: string[]): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (requestIds.length === 0) return {};

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("requests")
    .update({ archived_at: new Date().toISOString(), archived_by: user?.id ?? null })
    .in("id", requestIds);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request",
    action: "archive",
    new_value: `${requestIds.length} заявки`,
  });

  revalidatePath("/requests");
  revalidatePath("/requests/archive");
  return {};
}

export async function restoreArchivedRequest(requestId: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { error } = await supabase
    .from("requests")
    .update({ archived_at: null, archived_by: null })
    .eq("id", requestId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request",
    entity_id: requestId,
    request_id: requestId,
    action: "unarchive",
  });

  revalidatePath("/requests");
  revalidatePath("/requests/archive");
  return {};
}

export async function updateVersionMeta(
  versionId: string,
  fields: { name?: string; budget?: number }
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const patch: Record<string, unknown> = {};
  if (fields.name !== undefined) patch.name = fields.name.trim();
  if (fields.budget !== undefined) patch.budget = fields.budget;

  const { error } = await supabase.from("request_versions").update(patch).eq("id", versionId);
  if (error) return { error: error.message };
  revalidatePath("/requests");
  return {};
}

export async function addItemsToVersion(
  versionId: string,
  requestId: string,
  product: ProductCatalogRow,
  selections: { variant: VariantSummary; warehouseId: string; quantity: number }[],
  isNew = false,
  priceOverride?: number | null
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (selections.length === 0) return { error: "Няма избрани бройки за поръчване." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const categoryName = await resolveCategoryLabel(supabase, product.tags);
  const warehouses = await resolveWarehouses(supabase, selections.map((s) => s.warehouseId));

  let unitPrice = product.purchase_price ?? 0;
  if (priceOverride != null && priceOverride !== product.purchase_price && user) {
    unitPrice = priceOverride;
    await supabase.rpc("sync_product_price_from_request", {
      p_product_id: product.product_id,
      p_price: priceOverride,
      p_request_id: requestId,
    });
  }

  const rows: NewItemRow[] = selections.map((sel) => {
    const wh = warehouses.get(sel.warehouseId);
    return {
      product_id: product.product_id,
      variant_id: sel.variant.id,
      product_name: product.name,
      brand: product.brand,
      category_name: categoryName,
      sku: applyPrefix(sel.variant.sku, wh?.sku_prefix ?? null),
      barcode: applyPrefix(sel.variant.barcode, wh?.barcode_prefix ?? null),
      size: sel.variant.size,
      image_path: product.primary_image_path,
      quantity: sel.quantity,
      unit_price: unitPrice,
      is_new: isNew,
      warehouse_id: sel.warehouseId,
      warehouse_name: wh?.name ?? null,
    };
  });

  const { error } = await mergeItemsIntoVersion(supabase, versionId, rows);
  if (error) return { error };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_add",
    new_value: `${product.name} (${selections.length} вариант(и))`,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

export async function addImportedItems(
  versionId: string,
  requestId: string,
  rows: {
    product: ProductCatalogRow;
    variant: VariantSummary;
    warehouseId: string;
    quantity: number;
    unitPrice: number | null;
  }[]
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (rows.length === 0) return { error: "Няма въведени бройки за поръчване." };

  const supabase = await createClient();
  const categoryCache = new Map<string, string | null>();
  const warehouses = await resolveWarehouses(supabase, rows.map((r) => r.warehouseId));

  const items: NewItemRow[] = [];
  for (const r of rows) {
    const tagsKey = r.product.tags.join(",");
    if (!categoryCache.has(tagsKey)) {
      categoryCache.set(tagsKey, await resolveCategoryLabel(supabase, r.product.tags));
    }
    const wh = warehouses.get(r.warehouseId);
    items.push({
      product_id: r.product.product_id,
      variant_id: r.variant.id,
      product_name: r.product.name,
      brand: r.product.brand,
      category_name: categoryCache.get(tagsKey) ?? null,
      sku: applyPrefix(r.variant.sku, wh?.sku_prefix ?? null),
      barcode: applyPrefix(r.variant.barcode, wh?.barcode_prefix ?? null),
      size: r.variant.size,
      image_path: r.product.primary_image_path,
      quantity: Math.max(1, Math.round(r.quantity)),
      unit_price: r.unitPrice ?? r.product.purchase_price ?? 0,
      warehouse_id: r.warehouseId,
      warehouse_name: wh?.name ?? null,
    });
  }

  const { error } = await mergeItemsIntoVersion(supabase, versionId, items);
  if (error) return { error };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_add",
    new_value: `Импортирани ${items.length} реда`,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/**
 * Batched version of updateItem() -- saves quantity and/or price for several
 * rows in one round trip (one fetch, updates fired in parallel, one activity
 * log insert, one revalidate) instead of one request per row. Used by the
 * "pending change + Запази" flow everywhere (mobile and desktop).
 */
export async function updateItemsFields(
  items: { id: string; quantity?: number; unit_price?: number }[],
  requestId: string
): Promise<ActionResult> {
  if (items.length === 0) return {};

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const ids = items.map((i) => i.id);
  const { data: before } = await supabase
    .from("request_items")
    .select("id, quantity, unit_price, product_id")
    .in("id", ids);
  const beforeMap = new Map((before ?? []).map((b) => [b.id as string, b]));

  const results = await Promise.all(
    items.map((i) => {
      const patch: Record<string, unknown> = {};
      if (i.quantity !== undefined) patch.quantity = i.quantity;
      if (i.unit_price !== undefined) patch.unit_price = i.unit_price;
      return supabase.from("request_items").update(patch).eq("id", i.id);
    })
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };

  const logRows: {
    entity_type: string;
    entity_id: string;
    request_id: string;
    action: string;
    field_name: string;
    old_value: string;
    new_value: string;
  }[] = [];
  const priceSyncs: { product_id: string; price: number }[] = [];

  for (const i of items) {
    const b = beforeMap.get(i.id);
    if (!b) continue;
    if (i.quantity !== undefined && i.quantity !== b.quantity) {
      logRows.push({
        entity_type: "request_item",
        entity_id: i.id,
        request_id: requestId,
        action: "item_update",
        field_name: "quantity",
        old_value: String(b.quantity),
        new_value: String(i.quantity),
      });
    }
    if (i.unit_price !== undefined && i.unit_price !== b.unit_price) {
      logRows.push({
        entity_type: "request_item",
        entity_id: i.id,
        request_id: requestId,
        action: "item_update",
        field_name: "unit_price",
        old_value: String(b.unit_price),
        new_value: String(i.unit_price),
      });
      if (b.product_id) priceSyncs.push({ product_id: b.product_id, price: i.unit_price });
    }
  }

  await logActivityBatch(supabase, logRows);

  if (priceSyncs.length > 0 && user) {
    await Promise.all(
      priceSyncs.map((s) =>
        supabase.rpc("sync_product_price_from_request", {
          p_product_id: s.product_id,
          p_price: s.price,
          p_request_id: requestId,
        })
      )
    );
    revalidatePath("/products");
  }

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/**
 * Manually reassigns a product's number to whatever the admin types --
 * moves every row that shares the product's current number (all its
 * sizes/warehouses) to the new one. Does NOT touch any other product's
 * number (no renumbering pass), so this can create or close a gap but
 * never shifts anything else -- consistent with product numbers being
 * stable once assigned (see mergeItemsIntoVersion).
 */
export async function updateProductNumber(
  itemIds: string[],
  versionId: string,
  requestId: string,
  newNumber: number
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (itemIds.length === 0) return {};
  if (!Number.isInteger(newNumber) || newNumber <= 0) {
    return { error: "Номерът трябва да е положително цяло число." };
  }

  const supabase = await createClient();
  const { data: before } = await supabase
    .from("request_items")
    .select("product_number")
    .in("id", itemIds)
    .limit(1)
    .maybeSingle();
  const oldNumber = before?.product_number;
  if (oldNumber === newNumber) return {};

  const { data: collision } = await supabase
    .from("request_items")
    .select("id")
    .eq("request_version_id", versionId)
    .eq("product_number", newNumber)
    .limit(1)
    .maybeSingle();
  if (collision) {
    return { error: `Номер ${newNumber} вече се използва от друг продукт в тази заявка.` };
  }

  const { error } = await supabase.from("request_items").update({ product_number: newNumber }).in("id", itemIds);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_update",
    field_name: "product_number",
    old_value: oldNumber != null ? String(oldNumber) : null,
    new_value: String(newNumber),
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

export async function toggleItemsNew(
  itemIds: string[],
  requestId: string,
  isNew: boolean
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (itemIds.length === 0) return {};

  const supabase = await createClient();
  const { error } = await supabase.from("request_items").update({ is_new: isNew }).in("id", itemIds);
  if (error) return { error: error.message };
  revalidatePath(`/requests/${requestId}`);
  return {};
}

export async function removeItem(itemId: string, requestId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: before } = await supabase
    .from("request_items")
    .select("product_name, size")
    .eq("id", itemId)
    .single();

  const { error } = await supabase.from("request_items").delete().eq("id", itemId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_remove",
    old_value: before ? `${before.product_name}${before.size ? " / " + before.size : ""}` : null,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

export async function removeItemGroup(
  productNumber: number,
  versionId: string,
  requestId: string
): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: before } = await supabase
    .from("request_items")
    .select("product_name")
    .eq("request_version_id", versionId)
    .eq("product_number", productNumber);

  const { error } = await supabase
    .from("request_items")
    .delete()
    .eq("request_version_id", versionId)
    .eq("product_number", productNumber);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_remove",
    old_value: before && before.length > 0 ? `${before[0].product_name} (${before.length} реда)` : null,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/** Floors the total across every warehouse, then hands out the remainder
 * one unit at a time, starting with `favorWarehouseId` (if any) so an odd
 * total rounds in that warehouse's favor. */
function splitTotalAcrossWarehouses(
  total: number,
  warehouseIds: string[],
  favorWarehouseId: string | null
): Map<string, number> {
  const base = Math.floor(total / warehouseIds.length);
  let remainder = total % warehouseIds.length;
  const order = favorWarehouseId
    ? [favorWarehouseId, ...warehouseIds.filter((id) => id !== favorWarehouseId)]
    : warehouseIds;
  const result = new Map(warehouseIds.map((id) => [id, base]));
  for (const id of order) {
    if (remainder <= 0) break;
    result.set(id, (result.get(id) ?? 0) + 1);
    remainder -= 1;
  }
  return result;
}

/**
 * Redistributes each (product, size)'s total quantity evenly across every
 * configured warehouse -- e.g. 9 pieces over 2 warehouses becomes 5/4,
 * favoring whichever warehouse is passed for the odd one out. Only touches
 * the given product numbers (or every group in the version, when omitted).
 */
export async function splitItemsEvenly(
  versionId: string,
  requestId: string,
  productNumbers: number[] | null,
  favorWarehouseId: string | null
): Promise<ActionResult> {
  const supabase = await createClient();

  let query = supabase.from("request_items").select("*").eq("request_version_id", versionId);
  if (productNumbers) query = query.in("product_number", productNumbers);
  const { data: items } = await query;
  if (!items || items.length === 0) return { error: "Няма артикули за разделяне." };

  const { data: warehouseRows } = await supabase.from("warehouses").select("*").order("sort_order");
  const warehouseList = warehouseRows ?? [];
  if (warehouseList.length < 2) return { error: "Трябва да има поне 2 склада, за да разделиш бройките." };
  const warehouseIds = warehouseList.map((w) => w.id as string);
  const warehouseById = new Map(warehouseList.map((w) => [w.id as string, w]));

  const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))] as string[];
  const { data: catalogRows } =
    productIds.length > 0
      ? await supabase.from("product_catalog").select("product_id, variants").in("product_id", productIds)
      : { data: [] };
  const catalogByProductId = new Map((catalogRows ?? []).map((p) => [p.product_id as string, p]));

  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const key = `${item.product_number}:${item.size ?? ""}`;
    const arr = groups.get(key) ?? [];
    arr.push(item);
    groups.set(key, arr);
  }

  const toInsert: Record<string, unknown>[] = [];
  const toDelete: string[] = [];
  let touchedGroups = 0;

  for (const groupItems of groups.values()) {
    const total = groupItems.reduce((sum, i) => sum + i.quantity, 0);
    if (total <= 0) continue;
    const split = splitTotalAcrossWarehouses(total, warehouseIds, favorWarehouseId);
    const first = groupItems[0];

    // A group with a legacy warehouse-less row (from before the warehouse
    // feature) can't be matched up warehouse-by-warehouse against the target
    // split, and neither can one whose row count doesn't match the number of
    // non-zero warehouses -- rebuild those from scratch rather than trying to
    // patch them in place, so no row is silently double-counted or orphaned.
    const currentByWarehouse = new Map(
      groupItems.filter((i) => i.warehouse_id).map((i) => [i.warehouse_id as string, i.quantity])
    );
    const hasLegacyRow = groupItems.some((i) => !i.warehouse_id);
    const targetCount = warehouseIds.filter((id) => (split.get(id) ?? 0) > 0).length;
    const alreadyMatches =
      !hasLegacyRow &&
      groupItems.length === targetCount &&
      warehouseIds.every((id) => (currentByWarehouse.get(id) ?? 0) === (split.get(id) ?? 0));
    if (alreadyMatches) continue;

    touchedGroups += 1;
    toDelete.push(...groupItems.map((i) => i.id));

    const catalogProduct = first.product_id ? catalogByProductId.get(first.product_id) : null;
    const variants = (catalogProduct?.variants ?? []) as VariantSummary[];
    const variant = variants.find((v) => v.id === first.variant_id);

    for (const whId of warehouseIds) {
      const newQty = split.get(whId) ?? 0;
      if (newQty <= 0) continue;
      const wh = warehouseById.get(whId);
      toInsert.push({
        request_version_id: versionId,
        product_number: first.product_number,
        product_id: first.product_id,
        variant_id: first.variant_id,
        product_name: first.product_name,
        brand: first.brand,
        category_name: first.category_name,
        size: first.size,
        image_path: first.image_path,
        quantity: newQty,
        unit_price: first.unit_price,
        is_new: first.is_new,
        is_dummy: first.is_dummy,
        warehouse_id: whId,
        warehouse_name: wh?.name ?? null,
        sku: variant ? applyPrefix(variant.sku, wh?.sku_prefix ?? null) : first.sku,
        barcode: variant ? applyPrefix(variant.barcode, wh?.barcode_prefix ?? null) : first.barcode,
      });
    }
  }

  if (touchedGroups === 0) {
    return { error: "Всичко вече е разделено по равно." };
  }

  // Delete before inserting -- the replacement rows can reuse the same
  // (variant_id, warehouse_id) pairs, which would collide with the unique
  // constraint if the old rows were still there.
  if (toDelete.length > 0) {
    const { error } = await supabase.from("request_items").delete().in("id", toDelete);
    if (error) return { error: error.message };
  }
  if (toInsert.length > 0) {
    const { error } = await supabase.from("request_items").insert(toInsert);
    if (error) return { error: error.message };
  }

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_update",
    new_value: `Разделени бройки по складове (${touchedGroups} артикула)`,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

export async function lockVersion(versionId: string, requestId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("lock_request_version", { p_version_id: versionId });
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_version",
    entity_id: versionId,
    request_id: requestId,
    action: "lock",
  });

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  return {};
}

export async function createNewVersion(requestId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_request_version", { p_request_id: requestId });
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_version",
    entity_id: data as string,
    request_id: requestId,
    action: "version_create",
  });

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  return { id: data as string };
}

/**
 * A "dummy" line: just a name, price and quantity for one warehouse, no
 * catalog product behind it -- for ordering something brand new that
 * doesn't have a real SKU/photo/barcode yet, without blocking the whole
 * order on catalog setup. See replaceDummyItem() for swapping it for a
 * real product once one exists.
 */
export async function addDummyItem(
  versionId: string,
  requestId: string,
  params: { name: string; price: number; quantity: number; warehouseId: string }
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const name = params.name.trim();
  if (!name) return { error: "Името е задължително." };
  if (!Number.isFinite(params.quantity) || params.quantity < 1) {
    return { error: "Бройките трябва да са поне 1." };
  }
  if (!Number.isFinite(params.price) || params.price < 0) {
    return { error: "Невалидна цена." };
  }

  const supabase = await createClient();
  const warehouses = await resolveWarehouses(supabase, [params.warehouseId]);
  const wh = warehouses.get(params.warehouseId);
  if (!wh) return { error: "Невалиден склад." };

  const nextNumber = await getNextProductNumber(supabase, versionId);

  const { error } = await supabase.from("request_items").insert({
    request_version_id: versionId,
    product_number: nextNumber,
    product_id: null,
    variant_id: null,
    product_name: name,
    brand: null,
    category_name: null,
    sku: null,
    barcode: null,
    size: null,
    image_path: null,
    quantity: Math.round(params.quantity),
    unit_price: params.price,
    is_new: false,
    is_dummy: true,
    warehouse_id: params.warehouseId,
    warehouse_name: wh.name,
  });
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_item",
    request_id: requestId,
    action: "item_add",
    new_value: `${name} (dummy)`,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/**
 * Swaps a dummy item for a real catalog product/variant -- fills in
 * product_id, variant_id, SKU/barcode (with the item's warehouse prefix),
 * photo, brand and category from the catalog, and clears is_dummy. Keeps
 * the quantity and price exactly as they were (those were already real,
 * unlike the missing catalog metadata).
 */
export async function replaceDummyItem(
  itemId: string,
  requestId: string,
  product: ProductCatalogRow,
  variantId: string
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { data: dummy } = await supabase
    .from("request_items")
    .select("id, is_dummy, warehouse_id")
    .eq("id", itemId)
    .single();
  if (!dummy) return { error: "Артикулът не е намерен." };
  if (!dummy.is_dummy) return { error: "Този артикул вече не е dummy." };

  const variant = product.variants.find((v) => v.id === variantId);
  if (!variant) return { error: "Невалиден вариант." };

  const categoryName = await resolveCategoryLabel(supabase, product.tags);
  const wh = dummy.warehouse_id
    ? (await resolveWarehouses(supabase, [dummy.warehouse_id])).get(dummy.warehouse_id)
    : undefined;

  const { error } = await supabase
    .from("request_items")
    .update({
      product_id: product.product_id,
      variant_id: variant.id,
      product_name: product.name,
      brand: product.brand,
      category_name: categoryName,
      sku: applyPrefix(variant.sku, wh?.sku_prefix ?? null),
      barcode: applyPrefix(variant.barcode, wh?.barcode_prefix ?? null),
      size: variant.size,
      image_path: product.primary_image_path,
      is_dummy: false,
    })
    .eq("id", itemId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request_item",
    entity_id: itemId,
    request_id: requestId,
    action: "item_update",
    field_name: "product",
    new_value: `Заменен с ${product.name}`,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/** Manual "does the supplier have it?" mark for one or more request lines.
 * status null clears the mark. supplierQty only means something for "diff". */
export async function setSupplierStatus(
  itemIds: string[],
  requestId: string,
  status: "ok" | "diff" | "none" | null,
  supplierQty: number | null = null
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (itemIds.length === 0) return {};

  const qty =
    status === "diff" && supplierQty !== null && Number.isFinite(supplierQty)
      ? Math.max(0, Math.round(supplierQty))
      : null;

  const supabase = await createClient();
  const { error } = await supabase
    .from("request_items")
    .update({ supplier_status: status, supplier_qty: qty })
    .in("id", itemIds);
  if (error) return { error: error.message };

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/** Removes several lines at once (used by "delete everything the supplier
 * doesn't have"). Only touches lines of the given draft version. */
export async function removeItems(
  itemIds: string[],
  versionId: string,
  requestId: string
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (itemIds.length === 0) return {};

  const supabase = await createClient();
  const { data: version } = await supabase
    .from("request_versions")
    .select("status")
    .eq("id", versionId)
    .single();
  if (!version || version.status !== "draft") return { error: "Версията е заключена." };

  const { data: before } = await supabase
    .from("request_items")
    .select("id, product_name, size")
    .eq("request_version_id", versionId)
    .in("id", itemIds);

  const { error } = await supabase
    .from("request_items")
    .delete()
    .eq("request_version_id", versionId)
    .in("id", itemIds);
  if (error) return { error: error.message };

  await logActivityBatch(
    supabase,
    (before ?? []).map((b) => ({
      entity_type: "request_item",
      request_id: requestId,
      action: "item_remove",
      old_value: `${b.product_name}${b.size ? " / " + b.size : ""} (няма при съплаера)`,
    }))
  );

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/** Adds one or more tracking numbers (split on new lines, commas or
 * semicolons -- NOT on spaces, a single number can contain one, e.g. "MB 0603") for a warehouse of the request. Works on locked requests too --
 * tracking is usually added after the order has been sent. */
export async function addTrackings(
  requestId: string,
  warehouseId: string,
  raw: string,
  packages: number
): Promise<{ error?: string; trackings?: RequestTracking[] }> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const numbers = Array.from(new Set(raw.split(/[\n\r,;]+/).map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean)));
  if (numbers.length === 0) return { error: "Въведи тракинг номер." };
  if (!Number.isInteger(packages) || packages < 1 || packages > 9999) {
    return { error: "Брой пакети трябва да е цяло число над 0." };
  }
  if (numbers.some((n) => n.length > 100)) return { error: "Тракинг номерът е твърде дълъг." };

  const supabase = await createClient();
  const [{ data: warehouse }, userResult] = await Promise.all([
    supabase.from("warehouses").select("id, name").eq("id", warehouseId).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  if (!warehouse) return { error: "Складът не е намерен." };

  const { data, error } = await supabase
    .from("request_trackings")
    .insert(
      numbers.map((tracking_number) => ({
        request_id: requestId,
        warehouse_id: warehouseId,
        tracking_number,
        packages,
        created_by: userResult.data.user?.id ?? null,
      }))
    )
    .select("*");
  if (error) return { error: error.message };

  await logActivityBatch(
    supabase,
    numbers.map((n) => ({
      entity_type: "request",
      entity_id: requestId,
      request_id: requestId,
      action: "tracking_add",
      new_value: `${warehouse.name}: ${n} (пакети: ${packages})`,
    }))
  );

  revalidatePath(`/requests/${requestId}`);
  return { trackings: (data as RequestTracking[]) ?? [] };
}

export async function deleteTracking(
  trackingId: string,
  requestId: string,
  label: string
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { error } = await supabase
    .from("request_trackings")
    .delete()
    .eq("id", trackingId)
    .eq("request_id", requestId);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "request",
    entity_id: requestId,
    request_id: requestId,
    action: "tracking_remove",
    old_value: label,
  });

  revalidatePath(`/requests/${requestId}`);
  return {};
}

/** "Преномериране": renumbers the products of a draft version 1..N in their
 * current order, closing gaps left by deleted products. */
export async function renumberProducts(
  versionId: string,
  requestId: string
): Promise<ActionResult & { changed?: number; items?: RequestItem[] }> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { data: version } = await supabase
    .from("request_versions")
    .select("status")
    .eq("id", versionId)
    .maybeSingle();
  if (!version) return { error: "Версията не е намерена." };
  if (version.status !== "draft") return { error: "Заключена версия не може да се преномерира." };

  const { data, error } = await supabase.rpc("compact_product_numbers", { p_version_id: versionId });
  if (error) return { error: error.message };
  const changed = (data as number | null) ?? 0;

  if (changed > 0) {
    await logActivity(supabase, {
      entity_type: "request",
      entity_id: requestId,
      request_id: requestId,
      action: "renumber",
      new_value: `${changed} реда`,
    });
  }

  // Hand back the fresh rows so the client can replace its list wholesale.
  // (Remapping numbers on the client is unsafe: realtime already delivers the
  // updated rows while this action is in flight.)
  const { data: items } = await supabase
    .from("request_items")
    .select("*")
    .eq("request_version_id", versionId)
    .order("product_number", { ascending: true })
    .order("created_at", { ascending: true });

  revalidatePath(`/requests/${requestId}`);
  return { changed, items: (items as RequestItem[]) ?? [] };
}
