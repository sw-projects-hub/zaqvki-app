"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdminError } from "@/lib/auth";

export interface ActionResult {
  error?: string;
  id?: string;
}

export async function createWarehouse(name: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const trimmed = name.trim();
  if (!trimmed) return { error: "Името на склада е задължително." };

  const supabase = await createClient();
  const { count } = await supabase.from("warehouses").select("id", { count: "exact", head: true });

  const { data, error } = await supabase
    .from("warehouses")
    .insert({ name: trimmed, sort_order: count ?? 0 })
    .select("id")
    .single();
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return { id: data.id };
}

export async function updateWarehouse(
  id: string,
  fields: { name?: string; sku_prefix?: string | null; barcode_prefix?: string | null; color?: string | null }
): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const patch: Record<string, unknown> = {};
  if (fields.name !== undefined) {
    const trimmed = fields.name.trim();
    if (!trimmed) return { error: "Името на склада е задължително." };
    patch.name = trimmed;
  }
  if (fields.sku_prefix !== undefined) patch.sku_prefix = fields.sku_prefix?.trim() || null;
  if (fields.barcode_prefix !== undefined) patch.barcode_prefix = fields.barcode_prefix?.trim() || null;
  if (fields.color !== undefined) patch.color = fields.color;

  const supabase = await createClient();
  const { error } = await supabase.from("warehouses").update(patch).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export async function deleteWarehouse(id: string): Promise<ActionResult> {
  const adminError = await requireAdminError();
  if (adminError) return { error: adminError };

  const supabase = await createClient();
  const { error } = await supabase.from("warehouses").delete().eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}
