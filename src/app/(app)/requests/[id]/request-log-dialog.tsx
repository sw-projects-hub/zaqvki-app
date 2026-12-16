"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime, formatMoney } from "@/lib/format";
import { normalizeSizeLabel } from "@/lib/sizes";

interface ActivityLogRow {
  id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  actor_id: string | null;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  create: "Заявката е създадена",
  item_add: "Добавен продукт",
  item_remove: "Премахнат продукт",
  lock: "Заявката е заключена",
  renumber: "Продуктите са преномерирани",
  tracking_add: "Добавен тракинг",
  tracking_remove: "Премахнат тракинг",
  version_create: "Създадена е нова версия",
  trash: "Преместена в кошчето",
  restore: "Възстановена от кошчето",
  archive: "Архивирана",
  unarchive: "Възстановена от архива",
};

const FIELD_LABELS: Record<string, string> = {
  quantity: "бройка",
  unit_price: "цена",
};

export function RequestLogDialog({
  open,
  onOpenChange,
  requestId,
  versionIds,
  profilesMap,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  versionIds: string[];
  profilesMap: Record<string, string>;
}) {
  const [rows, setRows] = useState<ActivityLogRow[] | null>(null);
  const [itemNames, setItemNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show a loading state while this open's fetch is in flight
    setRows(null);
    const supabase = createClient();

    Promise.all([
      supabase
        .from("activity_log")
        .select("*")
        .eq("request_id", requestId)
        .order("created_at", { ascending: false }),
      versionIds.length > 0
        ? supabase.from("request_items").select("id, product_name, size").in("request_version_id", versionIds)
        : Promise.resolve({ data: [] as { id: string; product_name: string; size: string | null }[] }),
    ]).then(([logRes, itemsRes]) => {
      if (cancelled) return;
      setRows((logRes.data as ActivityLogRow[]) ?? []);
      const map: Record<string, string> = {};
      for (const it of itemsRes.data ?? []) {
        map[it.id] = it.size ? `${it.product_name} (${normalizeSizeLabel(it.size)})` : it.product_name;
      }
      setItemNames(map);
    });

    return () => {
      cancelled = true;
    };
  }, [open, requestId, versionIds]);

  function describe(row: ActivityLogRow): string {
    if (row.action === "item_update" && row.field_name) {
      const fieldLabel = FIELD_LABELS[row.field_name] ?? row.field_name;
      const itemName = row.entity_id ? itemNames[row.entity_id] : undefined;
      const isPrice = row.field_name === "unit_price";
      const oldVal = isPrice && row.old_value !== null ? formatMoney(Number(row.old_value)) : row.old_value;
      const newVal = isPrice && row.new_value !== null ? formatMoney(Number(row.new_value)) : row.new_value;
      return `Промяна на ${fieldLabel}${itemName ? ` за „${itemName}“` : ""}: ${oldVal} → ${newVal}`;
    }
    const label = ACTION_LABELS[row.action] ?? row.action;
    const detail = row.action === "item_remove" || row.action === "tracking_remove" ? row.old_value : row.new_value;
    return detail ? `${label}: ${detail}` : label;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Лог на заявката</DialogTitle>
        </DialogHeader>
        {rows === null ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Зареждане...</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Няма записана активност.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row.id} className="rounded-md border p-2.5 text-sm">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{profilesMap[row.actor_id ?? ""] ?? "—"}</span>
                  <span>{formatDateTime(row.created_at)}</span>
                </div>
                <p className="mt-1">{describe(row)}</p>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
