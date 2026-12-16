"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/activity";
import type { Role } from "@/lib/supabase/types";

export interface ActionResult {
  error?: string;
}

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, supabase };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return { ok: profile?.role === "admin", supabase, userId: user.id };
}

export async function createUser(
  email: string,
  password: string,
  fullName: string,
  role: Role
): Promise<ActionResult> {
  const check = await requireAdmin();
  if (!check.ok) return { error: "Само администратор може да създава потребители." };

  if (!email.trim() || !password) return { error: "Имейл и парола са задължителни." };
  if (password.length < 6) return { error: "Паролата трябва да е поне 6 символа." };

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: email.trim(),
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName.trim() || null, role },
  });

  if (error) {
    return { error: error.message.includes("already been registered") ? "Имейлът вече се използва." : error.message };
  }

  await logActivity(check.supabase, {
    entity_type: "user",
    entity_id: data.user?.id,
    action: "create",
    new_value: `${email} (${role})`,
  });

  revalidatePath("/users");
  return {};
}

export async function updateUserRole(userId: string, role: Role): Promise<ActionResult> {
  const check = await requireAdmin();
  if (!check.ok) return { error: "Само администратор може да управлява роли." };

  const { error } = await check.supabase.from("profiles").update({ role }).eq("id", userId);
  if (error) return { error: error.message };

  await logActivity(check.supabase, {
    entity_type: "user",
    entity_id: userId,
    action: "update",
    field_name: "role",
    new_value: role,
  });

  revalidatePath("/users");
  return {};
}

export async function deleteUser(userId: string): Promise<ActionResult> {
  const check = await requireAdmin();
  if (!check.ok) return { error: "Само администратор може да изтрива потребители." };
  if (check.userId === userId) return { error: "Не можете да изтриете собствения си акаунт." };

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { error: error.message };

  await logActivity(check.supabase, {
    entity_type: "user",
    entity_id: userId,
    action: "delete",
  });

  revalidatePath("/users");
  return {};
}
