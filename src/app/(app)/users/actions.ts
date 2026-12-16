"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/activity";
import { HUB_APP } from "@/lib/hub";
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
    ...(HUB_APP ? { app_metadata: { apps: [HUB_APP] } } : {}),
  });

  let userId = data.user?.id;

  if (error) {
    const isDuplicate =
      error.code === "email_exists" || /already (been )?registered|already exists/i.test(error.message);
    if (!isDuplicate) return { error: error.message };
    if (!HUB_APP) return { error: "Имейлът вече се използва." };

    // Shared Supabase project: the user exists (e.g. from another app) —
    // grant access to this app without touching their password.
    const result = await grantAppToExistingUser(admin, email.trim());
    if ("error" in result) return { error: result.error };
    userId = result.userId;

    // The new-user trigger didn't fire for this app, so make sure a profile exists
    // (an existing profile, including its role, is left untouched).
    const { error: profileError } = await admin
      .from("profiles")
      .upsert(
        { id: userId, email: email.trim(), full_name: fullName.trim() || null, role },
        { onConflict: "id", ignoreDuplicates: true }
      );
    if (profileError) return { error: profileError.message };
  }

  await logActivity(check.supabase, {
    entity_type: "user",
    entity_id: userId,
    action: "create",
    new_value: `${email} (${role})`,
  });

  revalidatePath("/users");
  return {};
}

async function findUserIdByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{ id: string; apps: unknown } | null> {
  const target = email.toLowerCase();
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((u) => u.email?.toLowerCase() === target);
    if (found) return { id: found.id, apps: found.app_metadata?.apps };
    if (data.users.length < perPage) return null;
  }
}

async function grantAppToExistingUser(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{ userId: string } | { error: string }> {
  let existing;
  try {
    existing = await findUserIdByEmail(admin, email);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Грешка при търсене на потребителя." };
  }
  if (!existing) return { error: "Имейлът вече се използва." };

  const apps = Array.isArray(existing.apps) ? (existing.apps as string[]) : [];
  if (apps.includes(HUB_APP)) return { error: "Имейлът вече се използва." };

  const { error } = await admin.auth.admin.updateUserById(existing.id, {
    app_metadata: { apps: [...apps, HUB_APP] },
  });
  if (error) return { error: error.message };
  return { userId: existing.id };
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
