"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import { restoreArchivedRequest } from "../actions";
import type { RequestOverviewRow } from "@/lib/supabase/types";

export function ArchiveClient({
  rows: initialRows,
  profilesMap,
}: {
  rows: RequestOverviewRow[];
  profilesMap: Record<string, string>;
}) {
  const [rows, setRows] = useState(initialRows);
  const [isPending, startTransition] = useTransition();

  function restore(row: RequestOverviewRow) {
    startTransition(async () => {
      const result = await restoreArchivedRequest(row.request_id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Заявката е възстановена в основния списък.");
        setRows((rs) => rs.filter((r) => r.request_id !== row.request_id));
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/requests">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-xl font-semibold">Архив на заявките</h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} архивирани заявки. Не се виждат от потребители.
          </p>
        </div>
      </div>

      {rows.length === 0 && (
        <p className="py-12 text-center text-sm text-muted-foreground">Архивът е празен.</p>
      )}

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.request_id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <div>
              <p className="font-medium">
                №{row.request_number} · {row.name}
                <Badge variant="outline" className="ml-2">
                  {formatMoney(row.budget)}
                </Badge>
              </p>
              <p className="text-xs text-muted-foreground">
                Архивирана от {profilesMap[row.archived_by ?? ""] ?? "—"} ·{" "}
                {formatDateTime(row.archived_at)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href={`/requests/${row.request_id}`}>Отвори</Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => restore(row)} disabled={isPending}>
                <RotateCcw className="size-3.5" />
                Възстанови
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
