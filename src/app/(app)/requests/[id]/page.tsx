import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { getProfilesMap } from "@/lib/profiles-map";
import { RequestDetailClient } from "./request-detail-client";
import type { RequestItem, RequestRow, RequestTracking, RequestVersion } from "@/lib/supabase/types";

export default async function RequestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [{ data: request }, { data: versions }, profilesMap, profile] = await Promise.all([
    supabase.from("requests").select("*").eq("id", id).single(),
    supabase
      .from("request_versions")
      .select("*")
      .eq("request_id", id)
      .order("version_number", { ascending: false }),
    getProfilesMap(),
    getCurrentProfile(),
  ]);

  if (!request || !versions || versions.length === 0) {
    notFound();
  }

  const isAdmin = profile?.role === "admin";
  if ((request as RequestRow).archived_at && !isAdmin) {
    notFound();
  }

  const currentVersion = (versions as RequestVersion[])[0];

  const { data: items } = await supabase
    .from("request_items")
    .select("*")
    .eq("request_version_id", currentVersion.id)
    .order("product_number", { ascending: true })
    .order("created_at", { ascending: true });

  const { data: trackings } = await supabase
    .from("request_trackings")
    .select("*")
    .eq("request_id", id)
    .order("created_at", { ascending: true });

  return (
    <RequestDetailClient
      request={request as RequestRow}
      versions={versions as RequestVersion[]}
      initialItems={(items as RequestItem[]) ?? []}
      initialTrackings={(trackings as RequestTracking[]) ?? []}
      profilesMap={profilesMap}
      isAdmin={isAdmin}
    />
  );
}
