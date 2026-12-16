import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { UsersClient } from "./users-client";
import type { Profile } from "@/lib/supabase/types";

export default async function UsersPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const { data: profiles } = await supabase.from("profiles").select("*").order("created_at");

  return <UsersClient profiles={(profiles as Profile[]) ?? []} currentUserId={profile.id} />;
}
