import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/supabase/types";

export async function getCurrentProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  return data as Profile | null;
}

/** Server actions that are admin-only call this first and bail out on a truthy result. */
export async function requireAdminError(): Promise<string | null> {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return "Само администратор може да извърши това действие.";
  return null;
}
