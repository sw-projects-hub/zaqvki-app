"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAdminError } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { addImportedItems } from "../requests/actions";
import type { ParsedInventoryRow } from "./parse";
import type { InventoryUploadType, ProductCatalogRow, VariantSummary } from "@/lib/supabase/types";

export interface ActionResult {
  error?: string;
}

export interface OrderRow {
  product: ProductCatalogRow;
  variant: VariantSummary;
  warehouseId: string;
  quantity: number;
}

/**
 * Persists the "Поръчай" quantities the admin has typed in Наличности, so
 * they survive a reload/tab switch instead of living only in React state.
 * Sends the full current set each time -- self-healing, and the table stays
 * small (bounded by however many rows currently have a draft quantity).
 * Each entry is keyed by (variant, warehouse) now that quantities are
 * entered per warehouse.
 */
export async function syncOrderDrafts(
  entries: { variantId: string; warehouseId: string; quantity: number }[]
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const active = entries.filter((e) => e.quantity > 0);
  const activeKeys = new Set(active.map((e) => `${e.variantId}:${e.warehouseId}`));

  const { data: existing } = await supabase.from("inventory_order_drafts").select("id, variant_id, warehouse_id");
  const idsToDelete = (existing ?? [])
    .filter((r) => !activeKeys.has(`${r.variant_id}:${r.warehouse_id}`))
    .map((r) => r.id as string);

  if (idsToDelete.length > 0) {
    await supabase.from("inventory_order_drafts").delete().in("id", idsToDelete);
  }
  if (active.length > 0) {
    const { error } = await supabase.from("inventory_order_drafts").upsert(
      active.map((e) => ({
        variant_id: e.variantId,
        warehouse_id: e.warehouseId,
        quantity: e.quantity,
        updated_by: user?.id ?? null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "variant_id,warehouse_id" }
    );
    if (error) return { error: error.message };
  }
  return {};
}

/** Clears drafts for (variant, warehouse) pairs that just got placed into a
 * real request. */
export async function clearOrderDrafts(
  pairs: { variantId: string; warehouseId: string }[]
): Promise<ActionResult> {
  if (pairs.length === 0) return {};
  const supabase = await createClient();
  const { data: existing } = await supabase.from("inventory_order_drafts").select("id, variant_id, warehouse_id");
  const keys = new Set(pairs.map((p) => `${p.variantId}:${p.warehouseId}`));
  const idsToDelete = (existing ?? [])
    .filter((r) => keys.has(`${r.variant_id}:${r.warehouse_id}`))
    .map((r) => r.id as string);
  if (idsToDelete.length === 0) return {};
  const { error } = await supabase.from("inventory_order_drafts").delete().in("id", idsToDelete);
  if (error) return { error: error.message };
  return {};
}

// Mirrors createRequest() in requests/actions.ts (request + its first draft
// version) but also seeds the version with the ordered rows in one go,
// instead of leaving the user to add them by hand afterwards.
export async function createRequestWithInventoryItems(
  name: string,
  budget: number,
  rows: OrderRow[]
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const trimmed = name.trim();
  if (!trimmed) return { error: "Името на заявката е задължително." };
  if (rows.length === 0) return { error: "Няма въведени бройки за поръчване." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Няма активна сесия." };

  const { data: request, error: reqError } = await supabase
    .from("requests")
    .insert({ created_by: user.id })
    .select("id")
    .single();
  if (reqError || !request) return { error: reqError?.message ?? "Грешка при създаване." };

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

  const itemsResult = await addImportedItems(
    version.id,
    request.id,
    rows.map((r) => ({
      product: r.product,
      variant: r.variant,
      warehouseId: r.warehouseId,
      quantity: r.quantity,
      unitPrice: r.product.purchase_price,
    }))
  );
  if (itemsResult.error) return { error: itemsResult.error };

  await clearOrderDrafts(rows.map((r) => ({ variantId: r.variant.id, warehouseId: r.warehouseId })));

  revalidatePath("/requests");
  redirect(`/requests/${request.id}`);
}

const INSERT_CHUNK_SIZE = 500;

export async function uploadInventoryFile(
  type: InventoryUploadType,
  warehouseId: string,
  fileName: string,
  rows: ParsedInventoryRow[]
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };
  if (rows.length === 0) return { error: "Файлът не съдържа разпознаваеми редове." };

  const supabase = await createClient();
  const { data: warehouse } = await supabase.from("warehouses").select("id").eq("id", warehouseId).maybeSingle();
  if (!warehouse) return { error: "Изберете склад." };

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: upload, error: uploadError } = await supabase
    .from("inventory_uploads")
    .insert({ type, warehouse_id: warehouseId, file_name: fileName, uploaded_by: user?.id ?? null })
    .select("id")
    .single();

  if (uploadError || !upload) {
    return { error: uploadError?.message ?? "Грешка при качване." };
  }

  const itemRows = rows.map((r) => ({
    upload_id: upload.id,
    sku: r.sku,
    barcode: r.barcode,
    product_name: r.productName,
    quantity: r.quantity,
    month_sales: r.monthSales,
  }));

  for (let i = 0; i < itemRows.length; i += INSERT_CHUNK_SIZE) {
    const chunk = itemRows.slice(i, i + INSERT_CHUNK_SIZE);
    const { error: itemsError } = await supabase.from("inventory_upload_items").insert(chunk);
    if (itemsError) {
      await supabase.from("inventory_uploads").delete().eq("id", upload.id);
      return { error: itemsError.message };
    }
  }

  await logActivity(supabase, {
    entity_type: "inventory_upload",
    entity_id: upload.id,
    action: "create",
    new_value: `${fileName} (${rows.length} реда)`,
  });

  revalidatePath("/inventory");
  return {};
}

export async function toggleInventoryUpload(id: string, enabled: boolean): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { error } = await supabase.from("inventory_uploads").update({ enabled }).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/inventory");
  return {};
}

export async function deleteInventoryUpload(id: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { data: before } = await supabase
    .from("inventory_uploads")
    .select("file_name")
    .eq("id", id)
    .single();
  const { error } = await supabase.from("inventory_uploads").delete().eq("id", id);
  if (error) return { error: error.message };

  await logActivity(supabase, {
    entity_type: "inventory_upload",
    entity_id: id,
    action: "delete",
    old_value: before?.file_name ?? null,
  });

  revalidatePath("/inventory");
  return {};
}

export async function hideInventoryVariant(variantId: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("inventory_hidden_variants")
    .upsert({ variant_id: variantId, hidden_by: user?.id ?? null }, { onConflict: "variant_id" });
  if (error) return { error: error.message };

  revalidatePath("/inventory");
  return {};
}

export async function unhideInventoryVariant(variantId: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { error } = await supabase
    .from("inventory_hidden_variants")
    .delete()
    .eq("variant_id", variantId);
  if (error) return { error: error.message };

  revalidatePath("/inventory");
  return {};
}
