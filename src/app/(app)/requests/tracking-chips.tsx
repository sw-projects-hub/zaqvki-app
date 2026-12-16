import { Truck } from "lucide-react";
import { CopyableCode } from "@/components/copyable-code";
import { cn } from "@/lib/utils";
import { warehouseColorByKey } from "@/lib/warehouse-colors";
import type { RequestTracking, Warehouse } from "@/lib/supabase/types";

// Read-only tracking chips (warehouse, number, package count) for the requests list.
export function TrackingChips({
  trackings,
  warehouses,
  className,
}: {
  trackings: RequestTracking[];
  warehouses: Warehouse[];
  className?: string;
}) {
  if (trackings.length === 0) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      <Truck className="size-3.5 text-muted-foreground" aria-label="Тракинг" />
      {trackings.map((t) => {
        const wh = warehouses.find((w) => w.id === t.warehouse_id);
        const color = wh ? warehouseColorByKey(wh.color) : null;
        return (
          <span
            key={t.id}
            className="inline-flex items-center gap-1 rounded-md border bg-background py-0.5 pl-1.5 pr-1 text-xs font-normal"
          >
            <span className={cn("size-2 rounded-full", color?.dot ?? "bg-muted-foreground")} />
            <span className="text-muted-foreground">{wh?.name ?? "Склад"}</span>
            <CopyableCode label="Тракинг" value={t.tracking_number} />
            <span className="text-muted-foreground" title="Брой пакети">
              · {t.packages} {t.packages === 1 ? "пакет" : "пакета"}
            </span>
          </span>
        );
      })}
    </span>
  );
}
