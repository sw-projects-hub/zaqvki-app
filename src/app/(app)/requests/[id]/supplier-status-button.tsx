"use client";

import { useState } from "react";
import { Circle, CircleCheck, CircleMinus, CircleX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { RequestItem, SupplierStatus } from "@/lib/supabase/types";

export const SUPPLIER_META: Record<
  SupplierStatus,
  { Icon: typeof CircleCheck; color: string; ring: string; title: string; hint: string }
> = {
  ok: {
    Icon: CircleCheck,
    color: "text-green-600 dark:text-green-500",
    ring: "border-green-500 bg-green-50 dark:bg-green-950/40",
    title: "Има",
    hint: "Съплаерът го има (колкото е заявено).",
  },
  diff: {
    Icon: CircleMinus,
    color: "text-amber-500",
    ring: "border-amber-400 bg-amber-50 dark:bg-amber-950/40",
    title: "Различно",
    hint: "Има го, но в различно количество от заявеното.",
  },
  none: {
    Icon: CircleX,
    color: "text-red-600 dark:text-red-500",
    ring: "border-red-500 bg-red-50 dark:bg-red-950/40",
    title: "Няма",
    hint: "Съплаерът не го има.",
  },
};

const UNSET_TITLE = "Не е отбелязано — цъкни, за да отбележиш";

/** The ✓ / − / ✗ mark on a request line. Click to open a small menu where it
 * is set by hand (nothing is uploaded or computed). */
export function SupplierStatusButton({
  item,
  canEdit,
  onChange,
}: {
  item: RequestItem;
  canEdit: boolean;
  onChange: (item: RequestItem, status: SupplierStatus | null, qty: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [qtyDraft, setQtyDraft] = useState("");
  const status = item.supplier_status;
  const meta = status ? SUPPLIER_META[status] : null;
  const Icon = meta?.Icon ?? Circle;

  function choose(next: SupplierStatus | null) {
    if (next === "diff") {
      const n = parseInt(qtyDraft, 10);
      onChange(item, "diff", Number.isNaN(n) ? null : n);
    } else {
      onChange(item, next, null);
    }
    if (next !== "diff") setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setQtyDraft(item.supplier_qty != null ? String(item.supplier_qty) : "");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex shrink-0 rounded-full p-0.5 hover:bg-muted",
            meta ? meta.color : "text-muted-foreground/50"
          )}
          title={meta ? `${meta.title} — цъкни за промяна` : UNSET_TITLE}
          aria-label={meta ? meta.title : "Отбележи наличност при съплаера"}
        >
          <Icon className="size-5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-2 p-2 text-sm" align="start">
        <p className="px-1 text-xs text-muted-foreground">
          {meta ? meta.hint : "Има ли го съплаерът?"}
          {status === "diff" && item.supplier_qty != null && ` Налично: ${item.supplier_qty} бр.`}
        </p>
        {canEdit ? (
          <>
            <div className="space-y-0.5">
              {(Object.keys(SUPPLIER_META) as SupplierStatus[]).map((s) => {
                const m = SUPPLIER_META[s];
                return (
                  <Button
                    key={s}
                    variant="ghost"
                    className={cn("w-full justify-start border", status === s ? m.ring : "border-transparent")}
                    onClick={() => choose(s)}
                  >
                    <m.Icon className={cn("size-4", m.color)} />
                    {m.title}
                  </Button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 px-1">
              <span className="shrink-0 text-xs text-muted-foreground">Налично (по избор):</span>
              <Input
                type="number"
                min={0}
                value={qtyDraft}
                onChange={(e) => setQtyDraft(e.target.value)}
                onBlur={() => status === "diff" && choose("diff")}
                className="h-7 w-20 px-1.5"
                aria-label="Налично количество при съплаера"
              />
              <span className="text-xs text-muted-foreground">бр.</span>
            </div>
            {status && (
              <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => choose(null)}>
                Изчисти отметката
              </Button>
            )}
          </>
        ) : (
          <p className="px-1 text-muted-foreground">Версията е само за четене.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
