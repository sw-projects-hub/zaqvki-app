import Link from "next/link";
import { Archive, Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { getProfilesMap } from "@/lib/profiles-map";
import { Button } from "@/components/ui/button";
import { RequestsListClient } from "./requests-list-client";
import type { RequestOverviewRow, RequestTracking, Warehouse } from "@/lib/supabase/types";

export default async function RequestsPage() {
  const supabase = await createClient();
  const profile = await getCurrentProfile();

  const [{ data: overview }, { data: trackingRows }, { data: warehouseRows }, profilesMap] = await Promise.all([
    supabase
      .from("request_overview")
      .select("*")
      .is("archived_at", null)
      .order("request_number", { ascending: false }),
    supabase.from("request_trackings").select("*").order("created_at", { ascending: true }),
    supabase.from("warehouses").select("*").order("sort_order"),
    getProfilesMap(),
  ]);

  const trackingsByRequest: Record<string, RequestTracking[]> = {};
  for (const t of (trackingRows as RequestTracking[]) ?? []) {
    (trackingsByRequest[t.request_id] ??= []).push(t);
  }

  const rows = (overview as RequestOverviewRow[]) ?? [];
  const isAdmin = profile?.role === "admin";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Заявки</h1>
          <p className="text-sm text-muted-foreground">{rows.length} заявки</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && (
            <Button variant="outline" asChild>
              <Link href="/requests/archive">
                <Archive className="size-4" />
                Архив
              </Link>
            </Button>
          )}
          {isAdmin && (
            <Button variant="outline" asChild>
              <Link href="/requests/trash">
                <Trash2 className="size-4" />
                Кошче
              </Link>
            </Button>
          )}
          {isAdmin && (
            <Button asChild>
              <Link href="/requests/new">
                <Plus className="size-4" />
                Нова заявка
              </Link>
            </Button>
          )}
        </div>
      </div>

      <RequestsListClient
        initialRows={rows}
        profilesMap={profilesMap}
        isAdmin={isAdmin}
        trackingsByRequest={trackingsByRequest}
        warehouses={(warehouseRows as Warehouse[]) ?? []}
      />
    </div>
  );
}
