import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { SettingsClient } from "./settings-client";
import type { Warehouse } from "@/lib/supabase/types";

export default async function SettingsPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const { data: warehouses } = await supabase.from("warehouses").select("*").order("sort_order");

  return <SettingsClient warehouses={(warehouses as Warehouse[]) ?? []} />;
}
