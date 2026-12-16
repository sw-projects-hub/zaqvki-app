import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDateTime, formatMoney } from "@/lib/format";
import { TrackingChips } from "./tracking-chips";
import type { RequestOverviewRow, RequestTracking, Warehouse } from "@/lib/supabase/types";

function StatusBadge({ status }: { status: string }) {
  return status === "locked" ? (
    <Badge variant="secondary">Заключена</Badge>
  ) : (
    <Badge variant="outline">Чернова</Badge>
  );
}

export function RequestListTable({
  rows,
  profilesMap = {},
  onDelete,
  selected,
  onToggleSelect,
  trackingsByRequest,
  warehouses = [],
}: {
  rows: RequestOverviewRow[];
  profilesMap?: Record<string, string>;
  onDelete?: (row: RequestOverviewRow) => void;
  selected?: Set<string>;
  onToggleSelect?: (id: string, checked: boolean) => void;
  trackingsByRequest?: Record<string, RequestTracking[]>;
  warehouses?: Warehouse[];
}) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Няма заявки.</p>;
  }

  return (
    <div className="space-y-2">
      {/* Mobile cards */}
      <div className="grid grid-cols-1 gap-2 sm:hidden">
        {rows.map((r) => {
          const overBudget = r.budget > 0 && r.total_value > r.budget;
          return (
            <div key={r.request_id} className="relative rounded-lg border p-3 hover:bg-accent">
              {onToggleSelect && (
                <div
                  className="absolute left-2 top-2 rounded bg-background/80 p-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={selected?.has(r.request_id) ?? false}
                    onCheckedChange={(c) => onToggleSelect(r.request_id, !!c)}
                  />
                </div>
              )}
              <Link href={`/requests/${r.request_id}`} className="block">
                <div className={`flex items-start justify-between gap-2 pr-6 ${onToggleSelect ? "pl-6" : ""}`}>
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">
                      №{r.request_number} · в.{r.version_number}
                    </p>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                {trackingsByRequest?.[r.request_id] && (
                  <div className="mt-1.5">
                    <TrackingChips trackings={trackingsByRequest[r.request_id]} warehouses={warehouses} />
                  </div>
                )}
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className={overBudget ? "font-medium text-destructive" : ""}>
                    {formatMoney(r.total_value)}
                  </span>
                  <span className="text-muted-foreground">от {formatMoney(r.budget)}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Редактирано от {profilesMap[r.last_edited_by ?? ""] ?? "—"} ·{" "}
                  {formatDateTime(r.last_edited_at)}
                </p>
              </Link>
              {onDelete && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-2"
                  onClick={() => onDelete(r)}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-lg border sm:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              {onToggleSelect && <th className="w-8 p-2" />}
              <th className="p-2 font-medium">Име</th>
              <th className="p-2 font-medium">Бюджет</th>
              <th className="p-2 font-medium">Стойност</th>
              <th className="p-2 font-medium">Статус</th>
              <th className="p-2 font-medium">Версия</th>
              <th className="p-2 font-medium">Създател</th>
              <th className="p-2 font-medium">Последна редакция</th>
              {onDelete && <th className="w-10 p-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const overBudget = r.budget > 0 && r.total_value > r.budget;
              return (
                <tr key={r.request_id} className="border-t hover:bg-accent/50">
                  {onToggleSelect && (
                    <td className="p-2">
                      <Checkbox
                        checked={selected?.has(r.request_id) ?? false}
                        onCheckedChange={(c) => onToggleSelect(r.request_id, !!c)}
                      />
                    </td>
                  )}
                  <td className="p-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link href={`/requests/${r.request_id}`} className="font-medium hover:underline">
                        №{r.request_number} · {r.name}
                      </Link>
                      {trackingsByRequest?.[r.request_id] && (
                        <TrackingChips trackings={trackingsByRequest[r.request_id]} warehouses={warehouses} />
                      )}
                    </div>
                  </td>
                  <td className="p-2">{formatMoney(r.budget)}</td>
                  <td className={cnValue(overBudget)}>{formatMoney(r.total_value)}</td>
                  <td className="p-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="p-2">в.{r.version_number}</td>
                  <td className="p-2">{profilesMap[r.created_by ?? ""] ?? "—"}</td>
                  <td className="p-2 text-muted-foreground">
                    {profilesMap[r.last_edited_by ?? ""] ?? "—"} · {formatDateTime(r.last_edited_at)}
                  </td>
                  {onDelete && (
                    <td className="p-2">
                      <Button variant="ghost" size="icon" onClick={() => onDelete(r)}>
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function cnValue(overBudget: boolean) {
  return `p-2 ${overBudget ? "font-medium text-destructive" : ""}`;
}
