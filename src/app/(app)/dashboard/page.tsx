import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { getProfilesMap } from "@/lib/profiles-map";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RequestListTable } from "../requests/request-list-table";
import type { RequestOverviewRow } from "@/lib/supabase/types";

export default async function DashboardPage() {
  const supabase = await createClient();
  const profile = await getCurrentProfile();
  const isAdmin = profile?.role === "admin";

  const [{ data: overview }, profilesMap] = await Promise.all([
    supabase
      .from("request_overview")
      .select("*")
      .is("archived_at", null)
      .order("version_created_at", { ascending: false }),
    getProfilesMap(),
  ]);

  const rows = (overview as RequestOverviewRow[]) ?? [];
  const draft = rows.filter((r) => r.status === "draft");
  const locked = rows.filter((r) => r.status === "locked");
  const recent = [...rows]
    .sort((a, b) => +new Date(b.last_edited_at) - +new Date(a.last_edited_at))
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Табло</h1>
          <p className="text-sm text-muted-foreground">Преглед на всички заявки за зареждане</p>
        </div>
        {isAdmin && (
          <Button asChild>
            <Link href="/requests/new">
              <Plus className="size-4" />
              Нова заявка
            </Link>
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Общо заявки</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{rows.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Чернови</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{draft.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Заключени</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{locked.length}</CardContent>
        </Card>
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Последно редактирани</h2>
        <RequestListTable rows={recent} profilesMap={profilesMap} />
      </div>
    </div>
  );
}
