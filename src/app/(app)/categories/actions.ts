"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logActivity } from "@/lib/activity";

export interface ActionResult {
  error?: string;
}

function parseTagRules(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

export async function createCategory(name: string, tagRulesRaw: string): Promise<ActionResult> {
  const trimmed = name.trim();
  if (!trimmed) return { error: "Името е задължително." };
  const tagRules = parseTagRules(tagRulesRaw);
  if (tagRules.length === 0) return { error: "Въведете поне един таг." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("categories")
    .insert({ name: trimmed, tag_rules: tagRules, created_by: user?.id })
    .select("id")
    .single();

  if (error) {
    return { error: error.code === "23505" ? "Вече има категория с това име." : error.message };
  }

  await logActivity(supabase, {
    entity_type: "category",
    entity_id: data.id,
    action: "create",
    new_value: trimmed,
  });

  revalidatePath("/categories");
  revalidatePath("/products");
  return {};
}

export async function updateCategory(id: string, name: string, tagRulesRaw: string): Promise<ActionResult> {
  const trimmed = name.trim();
  if (!trimmed) return { error: "Името е задължително." };
  const tagRules = parseTagRules(tagRulesRaw);
  if (tagRules.length === 0) return { error: "Въведете поне един таг." };

  const supabase = await createClient();
  const { data: before } = await supabase.from("categories").select("name").eq("id", id).single();
  const { error } = await supabase
    .from("categories")
    .update({ name: trimmed, tag_rules: tagRules })
    .eq("id", id);

  if (error) {
    return { error: error.code === "23505" ? "Вече има категория с това име." : error.message };
  }

  await logActivity(supabase, {
    entity_type: "category",
    entity_id: id,
    action: "update",
    field_name: "name",
    old_value: before?.name ?? null,
    new_value: trimmed,
  });

  revalidatePath("/categories");
  revalidatePath("/products");
  return {};
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: before } = await supabase.from("categories").select("name").eq("id", id).single();
  const { error } = await supabase.from("categories").delete().eq("id", id);

  if (error) {
    return { error: error.message };
  }

  await logActivity(supabase, {
    entity_type: "category",
    entity_id: id,
    action: "delete",
    old_value: before?.name ?? null,
  });

  revalidatePath("/categories");
  revalidatePath("/products");
  return {};
}

// Shipping dimensions (for the "Warehouse - Create New Products" export) and
// the recommended minimum selling price -- all edited inline in the
// categories table (one field at a time, via its own partial update) so this
// is kept separate from updateCategory (name/tags) which is only edited via
// dialog. A partial update matters here: these fields sit in adjacent inputs
// a user can blur in quick succession, and writing all of them from
// client-held state on every save would let an update for one field clobber
// another field's value that hasn't made it back from the server yet.
export async function updateCategoryDimension(
  id: string,
  field: "length_cm" | "width_cm" | "height_cm" | "weight_kg" | "min_sale_price_eur",
  value: number | null
): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("categories")
    .update({ [field]: value })
    .eq("id", id);

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/categories");
  return {};
}
