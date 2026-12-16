import { createClient } from "@/lib/supabase/server";

export async function getProfilesMap(): Promise<Record<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email");
  const map: Record<string, string> = {};
  for (const p of data ?? []) {
    map[p.id] = p.full_name || p.email;
  }
  return map;
}
