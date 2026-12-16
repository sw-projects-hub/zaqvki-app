import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "@/lib/profiles-map";
import { ArchiveClient } from "./archive-client";
import type { RequestOverviewRow } from "@/lib/supabase/types";

export default async function RequestsArchivePage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") redirect("/requests");

  const supabase = await createClient();
  const [{ data: overview }, profilesMap] = await Promise.all([
    supabase
      .from("request_overview")
      .select("*")
      .not("archived_at", "is", null)
      .order("archived_at", { ascending: false }),
    getProfilesMap(),
  ]);

  return (
    <ArchiveClient rows={(overview as RequestOverviewRow[]) ?? []} profilesMap={profilesMap} />
  );
}
