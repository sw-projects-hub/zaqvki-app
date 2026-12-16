import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "@/lib/profiles-map";
import { TrashClient } from "./trash-client";
import type { RequestRow, RequestVersion } from "@/lib/supabase/types";

export interface TrashedRequestRow {
  request: RequestRow;
  latestVersion: RequestVersion | null;
}

export default async function RequestsTrashPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") redirect("/requests");

  const supabase = await createClient();
  const [{ data: requests }, profilesMap] = await Promise.all([
    supabase
      .from("requests")
      .select("*")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false }),
    getProfilesMap(),
  ]);

  const requestIds = (requests ?? []).map((r) => r.id);
  const { data: versions } = requestIds.length
    ? await supabase
        .from("request_versions")
        .select("*")
        .in("request_id", requestIds)
        .order("version_number", { ascending: false })
    : { data: [] };

  const latestByRequest = new Map<string, RequestVersion>();
  for (const v of (versions as RequestVersion[]) ?? []) {
    if (!latestByRequest.has(v.request_id)) latestByRequest.set(v.request_id, v);
  }

  const rows: TrashedRequestRow[] = ((requests as RequestRow[]) ?? []).map((r) => ({
    request: r,
    latestVersion: latestByRequest.get(r.id) ?? null,
  }));

  return <TrashClient rows={rows} profilesMap={profilesMap} />;
}
