"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime, formatMoney } from "@/lib/format";
import { normalizeSizeLabel } from "@/lib/sizes";
import { Badge } from "@/components/ui/badge";
import type { RequestItem, RequestVersion } from "@/lib/supabase/types";

interface Diff {
  added: RequestItem[];
  removed: RequestItem[];
  changed: { item: RequestItem; field: string; from: string; to: string }[];
  metaChanges: { field: string; from: string; to: string }[];
}

function itemKey(item: RequestItem) {
  return item.variant_id ?? `${item.product_id ?? item.product_name}-${item.size ?? ""}`;
}

function diffVersions(
  prevItems: RequestItem[],
  prev: RequestVersion | null,
  curItems: RequestItem[],
  cur: RequestVersion
): Diff {
  const prevMap = new Map(prevItems.map((i) => [itemKey(i), i]));
  const curMap = new Map(curItems.map((i) => [itemKey(i), i]));

  const added: RequestItem[] = [];
  const removed: RequestItem[] = [];
  const changed: Diff["changed"] = [];

  for (const [key, item] of curMap) {
    const before = prevMap.get(key);
    if (!before) {
      added.push(item);
    } else {
      if (before.quantity !== item.quantity) {
        changed.push({ item, field: "Бройки", from: String(before.quantity), to: String(item.quantity) });
      }
      if (before.unit_price !== item.unit_price) {
        changed.push({
          item,
          field: "Покупна цена",
          from: formatMoney(before.unit_price),
          to: formatMoney(item.unit_price),
        });
      }
    }
  }
  for (const [key, item] of prevMap) {
    if (!curMap.has(key)) removed.push(item);
  }

  const metaChanges: Diff["metaChanges"] = [];
  if (prev && prev.name !== cur.name) {
    metaChanges.push({ field: "Име", from: prev.name, to: cur.name });
  }
  if (prev && prev.budget !== cur.budget) {
    metaChanges.push({ field: "Бюджет", from: formatMoney(prev.budget), to: formatMoney(cur.budget) });
  }

  return { added, removed, changed, metaChanges };
}

export function VersionHistory({
  versions,
  profilesMap,
}: {
  versions: RequestVersion[];
  profilesMap: Record<string, string>;
}) {
  const [itemsByVersion, setItemsByVersion] = useState<Record<string, RequestItem[]>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    Promise.all(
      versions.map((v) =>
        supabase
          .from("request_items")
          .select("*")
          .eq("request_version_id", v.id)
          .then(({ data }) => [v.id, (data as RequestItem[]) ?? []] as const)
      )
    ).then((entries) => {
      setItemsByVersion(Object.fromEntries(entries));
      setLoaded(true);
    });
  }, [versions]);

  const ordered = [...versions].sort((a, b) => a.version_number - b.version_number);

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Зареждане на историята...</p>;
  }

  return (
    <div className="space-y-3">
      {[...ordered].reverse().map((v, idx) => {
        const prev = ordered[ordered.length - 2 - idx];
        const diff = diffVersions(
          prev ? itemsByVersion[prev.id] ?? [] : [],
          prev ?? null,
          itemsByVersion[v.id] ?? [],
          v
        );
        const hasChanges =
          diff.added.length + diff.removed.length + diff.changed.length + diff.metaChanges.length > 0;

        return (
          <div key={v.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-medium">Версия {v.version_number}</span>
                <Badge variant={v.status === "locked" ? "secondary" : "outline"}>
                  {v.status === "locked" ? "Заключена" : "Чернова"}
                </Badge>
              </div>
              <span className="text-xs text-muted-foreground">
                {profilesMap[v.created_by ?? ""] ?? "—"} · {formatDateTime(v.created_at)}
              </span>
            </div>

            {v.status === "locked" && v.locked_at && (
              <p className="mt-1 text-xs text-muted-foreground">
                Заключена от {profilesMap[v.locked_by ?? ""] ?? "—"} на {formatDateTime(v.locked_at)}
              </p>
            )}

            {idx === ordered.length - 1 ? (
              <p className="mt-2 text-sm text-muted-foreground">Първоначална версия.</p>
            ) : !hasChanges ? (
              <p className="mt-2 text-sm text-muted-foreground">Няма промени спрямо предишната версия.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {diff.metaChanges.map((m, i) => (
                  <li key={`m-${i}`}>
                    <span className="text-muted-foreground">{m.field}:</span> {m.from} → {m.to}
                  </li>
                ))}
                {diff.added.map((item) => (
                  <li key={`a-${item.id}`} className="text-emerald-600 dark:text-emerald-500">
                    + {item.product_name}
                    {item.size ? ` (${normalizeSizeLabel(item.size)})` : ""} × {item.quantity}
                  </li>
                ))}
                {diff.removed.map((item) => (
                  <li key={`r-${item.id}`} className="text-destructive">
                    − {item.product_name}
                    {item.size ? ` (${normalizeSizeLabel(item.size)})` : ""}
                  </li>
                ))}
                {diff.changed.map((c, i) => (
                  <li key={`c-${i}`}>
                    {c.item.product_name}
                    {c.item.size ? ` (${normalizeSizeLabel(c.item.size)})` : ""} — {c.field}: {c.from} → {c.to}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
