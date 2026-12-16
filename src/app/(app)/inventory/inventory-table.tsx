"use client";

import { memo, useMemo } from "react";
import Image from "next/image";
import { Eye, EyeOff, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { productImagePublicUrl } from "@/lib/storage";
import { normalizeSizeLabel } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import { warehouseColorByKey, warehouseColorFallback, type WarehouseColor } from "@/lib/warehouse-colors";
import { EMPTY_STOCK, type InventorySummaryRow } from "./aggregate";
import { RESTOCK_STYLE, restockAlert } from "./restock";
import type { Warehouse } from "@/lib/supabase/types";

// Column widths (px) shared by the sticky header and the body rows so they
// always line up. Each warehouse contributes one colored group of five
// columns; everything scrolls together in one box.
const W = { check: 40, image: 72, product: 224, stat: 80, sales: 96, order: 112, code: 160, action: 40 };
const GROUP_WIDTH = W.stat * 3 + W.sales + W.order;
// Optional pair of columns right after the product: stock + incoming and
// month sales summed over every warehouse.
const COMBINED = { total: 88, sold: 96 };
const COMBINED_WIDTH = COMBINED.total + COMBINED.sold;
const px = (n: number) => ({ width: n, minWidth: n });

type Colored = { warehouse: Warehouse; color: WarehouseColor | null };

export function InventoryTable({
  warehouses,
  rows,
  hiddenIds,
  selectedIds,
  orderQty,
  orderTotalsByWarehouse,
  productOrderTotals,
  totalRowCount,
  showCombined,
  restockDay,
  restockHorizon,
  onToggleSelect,
  onToggleSelectAll,
  onOrderChange,
  onImageClick,
  onHide,
  onUnhide,
}: {
  warehouses: Warehouse[];
  rows: InventorySummaryRow[];
  hiddenIds: Set<string>;
  selectedIds: Set<string>;
  orderQty: Record<string, Record<string, string>>;
  orderTotalsByWarehouse: Record<string, number>;
  productOrderTotals: Map<string, number>;
  totalRowCount: number;
  showCombined: boolean;
  /** Day of the month to judge restocking by, or null when signals are off. */
  restockDay: number | null;
  restockHorizon: number;
  onToggleSelect: (variantId: string, checked: boolean) => void;
  onToggleSelectAll: (ids: string[], checked: boolean) => void;
  onOrderChange: (variantId: string, warehouseId: string, value: string) => void;
  onImageClick: (row: InventorySummaryRow) => void;
  onHide: (variantId: string) => void;
  onUnhide: (variantId: string) => void;
}) {
  const groups: Colored[] = useMemo(
    () =>
      warehouses.map((w) => ({
        warehouse: w,
        color: warehouseColorByKey(w.color) ?? warehouseColorFallback(w.name),
      })),
    [warehouses]
  );

  const visibleRows = useMemo(() => rows.filter((r) => !hiddenIds.has(r.variant.id)), [rows, hiddenIds]);
  const hiddenRows = useMemo(() => rows.filter((r) => hiddenIds.has(r.variant.id)), [rows, hiddenIds]);
  const visibleIds = useMemo(() => visibleRows.map((r) => r.variant.id), [visibleRows]);
  const hiddenRowIds = useMemo(() => hiddenRows.map((r) => r.variant.id), [hiddenRows]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const allHiddenSelected = hiddenRowIds.length > 0 && hiddenRowIds.every((id) => selectedIds.has(id));

  const totalsByWarehouse = useMemo(() => {
    const out: Record<string, { warehouse: number; incoming: number; total: number; monthSales: number }> = {};
    for (const w of warehouses) out[w.id] = { warehouse: 0, incoming: 0, total: 0, monthSales: 0 };
    for (const r of rows) {
      for (const w of warehouses) {
        const s = r.byWarehouse[w.id] ?? EMPTY_STOCK;
        out[w.id].warehouse += s.warehouseQty;
        out[w.id].incoming += s.incomingQty;
        out[w.id].total += s.totalQty;
        out[w.id].monthSales += s.monthSales;
      }
    }
    return out;
  }, [rows, warehouses]);

  // Combined columns always span every warehouse, even when the view is
  // narrowed to one -- they're the cross-warehouse picture.
  const combinedTotals = useMemo(() => {
    let total = 0;
    let sold = 0;
    for (const r of rows) {
      for (const s of Object.values(r.byWarehouse)) {
        total += s.totalQty;
        sold += s.monthSales;
      }
    }
    return { total, sold };
  }, [rows]);

  const combinedCols = showCombined ? 2 : 0;
  const minWidth =
    W.check + W.image + W.product + (showCombined ? COMBINED_WIDTH : 0) + GROUP_WIDTH * groups.length + W.code + W.action;
  const colCount = 5 + combinedCols + groups.length * 5;

  const colgroup = (
    <colgroup>
      <col style={px(W.check)} />
      <col style={px(W.image)} />
      <col style={px(W.product)} />
      {showCombined && (
        <>
          <col style={px(COMBINED.total)} />
          <col style={px(COMBINED.sold)} />
        </>
      )}
      {groups.map((g) => (
        <GroupCols key={g.warehouse.id} />
      ))}
      <col />
      <col style={px(W.action)} />
    </colgroup>
  );

  function renderRow(row: InventorySummaryRow, idx: number, list: InventorySummaryRow[], hidden: boolean) {
    const isFirstOfProduct = idx === 0 || list[idx - 1].product.product_id !== row.product.product_id;
    return (
      <InventoryRow
        key={row.variant.id}
        row={row}
        groups={groups}
        showCombined={showCombined}
        restockDay={restockDay}
        restockHorizon={restockHorizon}
        productTotal={!hidden && isFirstOfProduct ? productOrderTotals.get(row.product.product_id) : undefined}
        selected={selectedIds.has(row.variant.id)}
        hidden={hidden}
        orderValues={orderQty[row.variant.id]}
        onToggleSelect={onToggleSelect}
        onOrderChange={onOrderChange}
        onImageClick={onImageClick}
        onHide={onHide}
        onUnhide={onUnhide}
      />
    );
  }

  return (
    <div className="max-h-[75vh] overflow-auto rounded-md border">
      <div style={{ minWidth }}>
        <div className="sticky top-0 z-10 border-b bg-card text-xs font-medium text-foreground">
          {/* Warehouse group bands, over the matching columns below */}
          <div className="flex">
            <div className="shrink-0" style={px(W.check + W.image + W.product)} />
            {showCombined && (
              <div
                className="flex shrink-0 items-center bg-muted px-3 py-1.5 text-sm font-semibold"
                style={px(COMBINED_WIDTH)}
              >
                Двата склада
              </div>
            )}
            {groups.map((g) => (
              <div
                key={g.warehouse.id}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 border-l-2 border-foreground/20 px-3 py-1.5 text-sm font-semibold",
                  g.color?.header,
                  g.color?.text
                )}
                style={px(GROUP_WIDTH)}
              >
                <span className={cn("inline-block size-2.5 rounded-full", g.color?.dot ?? "bg-muted-foreground/40")} />
                {g.warehouse.name}
              </div>
            ))}
          </div>
          <div className="flex">
            <div className="flex shrink-0 items-center p-2" style={px(W.check)}>
              <Checkbox checked={allVisibleSelected} onCheckedChange={(c) => onToggleSelectAll(visibleIds, !!c)} />
            </div>
            <div className="shrink-0" style={px(W.image)} />
            <div className="flex shrink-0 items-center p-2" style={px(W.product)}>
              Продукт
            </div>
            {showCombined && (
              <div className="flex shrink-0 bg-muted/50">
                <StatHead width={COMBINED.total} label="Общо" value={combinedTotals.total} />
                <StatHead
                  width={COMBINED.sold}
                  label="Продадени"
                  value={combinedTotals.sold}
                  className="text-red-800 dark:text-red-400"
                />
              </div>
            )}
            {groups.map((g) => {
              const t = totalsByWarehouse[g.warehouse.id];
              return (
                <div key={g.warehouse.id} className={cn("flex shrink-0", g.color?.row)}>
                  <StatHead
                    width={W.stat}
                    label="На склад"
                    value={t.warehouse}
                    className="border-l-2 border-foreground/20"
                  />
                  <StatHead width={W.stat} label="Входящи" value={t.incoming} />
                  <StatHead width={W.stat} label="Общо" value={t.total} />
                  <StatHead
                    width={W.sales}
                    label="Продажби от началото на месеца"
                    value={t.monthSales}
                    className="text-red-800 dark:text-red-400"
                  />
                  <StatHead width={W.order} label="Поръчай" value={orderTotalsByWarehouse[g.warehouse.id] ?? 0} />
                </div>
              );
            })}
            <div className="flex flex-1 items-center py-2 pl-4" style={{ minWidth: W.code }}>
              SKU / Barcode
            </div>
            <div className="shrink-0" style={px(W.action)} />
          </div>
        </div>

        <table className="w-full table-fixed text-sm" style={{ minWidth }}>
          {colgroup}
          <tbody>
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={colCount} className="py-8 text-center text-sm text-muted-foreground">
                  {totalRowCount === 0
                    ? "Качи файл с наличности или заявка, за да видиш сборувани количества."
                    : "Няма съвпадения."}
                </td>
              </tr>
            )}
            {visibleRows.map((row, idx) => renderRow(row, idx, visibleRows, false))}
            {hiddenRows.length > 0 && (
              <>
                <tr className="border-b bg-muted/40">
                  <td className="py-2">
                    <div className="flex justify-center">
                      <Checkbox
                        checked={allHiddenSelected}
                        onCheckedChange={(c) => onToggleSelectAll(hiddenRowIds, !!c)}
                        aria-label="Маркирай всички скрити"
                      />
                    </div>
                  </td>
                  <td colSpan={colCount - 1} className="py-2 pl-2 text-sm font-medium text-muted-foreground">
                    Скрити ({hiddenRows.length})
                  </td>
                </tr>
                {hiddenRows.map((row, idx) => renderRow(row, idx, hiddenRows, true))}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GroupCols() {
  return (
    <>
      <col style={px(W.stat)} />
      <col style={px(W.stat)} />
      <col style={px(W.stat)} />
      <col style={px(W.sales)} />
      <col style={px(W.order)} />
    </>
  );
}

function StatHead({
  label,
  value,
  width,
  className,
}: {
  label: string;
  value: number;
  width: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-end justify-center whitespace-normal px-3 py-2 text-right leading-tight",
        className
      )}
      style={px(width)}
    >
      <span>{label}</span>
      <span className="text-sm font-bold">{value}</span>
    </div>
  );
}

// Memoized: a keystroke in one "Поръчай" box re-renders the whole page, and
// a table of ~1000 rows is too much to redo every time.
const InventoryRow = memo(function InventoryRow({
  row,
  groups,
  showCombined,
  restockDay,
  restockHorizon,
  productTotal,
  selected,
  hidden,
  orderValues,
  onToggleSelect,
  onOrderChange,
  onImageClick,
  onHide,
  onUnhide,
}: {
  row: InventorySummaryRow;
  groups: Colored[];
  showCombined: boolean;
  restockDay: number | null;
  restockHorizon: number;
  productTotal?: number;
  selected: boolean;
  hidden: boolean;
  orderValues: Record<string, string> | undefined;
  onToggleSelect: (variantId: string, checked: boolean) => void;
  onOrderChange: (variantId: string, warehouseId: string, value: string) => void;
  onImageClick: (row: InventorySummaryRow) => void;
  onHide: (variantId: string) => void;
  onUnhide: (variantId: string) => void;
}) {
  const imageUrl = productImagePublicUrl(row.product.primary_image_path);
  const size = normalizeSizeLabel(row.variant.size);
  const variantId = row.variant.id;
  let combinedTotal = 0;
  let combinedSold = 0;
  for (const s of Object.values(row.byWarehouse)) {
    combinedTotal += s.totalQty;
    combinedSold += s.monthSales;
  }
  const alert = !hidden && restockDay !== null ? restockAlert(combinedTotal, combinedSold, restockDay, restockHorizon) : null;
  const style = alert ? RESTOCK_STYLE[alert.level] : null;
  return (
    <tr className={cn("border-b", hidden && "opacity-60", selected && "bg-muted/40")}>
      <td className={cn("py-2", style?.cell, style?.accent)}>
        <div className="flex justify-center">
          <Checkbox checked={selected} onCheckedChange={(c) => onToggleSelect(variantId, !!c)} />
        </div>
      </td>
      <td className={cn("py-2", style?.cell)}>
        <button
          type="button"
          onClick={() => onImageClick(row)}
          disabled={row.product.image_count === 0}
          className="relative mx-auto block size-14 shrink-0 overflow-hidden rounded-md bg-muted"
        >
          {imageUrl ? (
            <Image src={imageUrl} alt={row.product.name} fill sizes="56px" className="object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <ImageOff className="size-4 text-muted-foreground" />
            </div>
          )}
        </button>
      </td>
      <td className={cn("py-2 pr-2 text-sm font-medium", style?.cell)}>
        <p className="truncate">{row.product.name}</p>
        <p className="truncate text-xs font-normal text-muted-foreground">
          {[row.product.brand, size].filter(Boolean).join(" · ") || "—"}
        </p>
        {alert && style && (
          <p className={cn("text-xs font-semibold", style.text)}>
            {style.label} · стига за {Math.floor(alert.coverDays)} дни
            {alert.suggestedQty > 0 ? ` · зареди ~${alert.suggestedQty} бр.` : ""}
          </p>
        )}
        {productTotal !== undefined && (
          <span className="mt-0.5 inline-flex items-center rounded-full bg-foreground/5 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">
            Общо: {productTotal} бр.
          </span>
        )}
      </td>
      {showCombined && (
        <>
          <td className={cn("px-3 py-2 text-right text-[15px] font-semibold", style?.cell ?? "bg-muted/50")}>
            {combinedTotal}
          </td>
          <td
            className={cn(
              "px-3 py-2 text-right text-[15px] font-semibold text-red-800 dark:text-red-400",
              style?.cell ?? "bg-muted/50"
            )}
          >
            {combinedSold}
          </td>
        </>
      )}
      {groups.map(({ warehouse, color }) => {
        const stock = row.byWarehouse[warehouse.id] ?? EMPTY_STOCK;
        const cell = cn("px-3 py-2 text-right text-[15px]", color?.row);
        return [
          <td key={`${warehouse.id}-wh`} className={cn(cell, "border-l-2 border-foreground/20")}>
            {stock.warehouseQty}
          </td>,
          <td key={`${warehouse.id}-in`} className={cell}>
            {stock.incomingQty}
          </td>,
          <td key={`${warehouse.id}-tot`} className={cn(cell, "font-semibold")}>
            {stock.totalQty}
          </td>,
          <td key={`${warehouse.id}-sales`} className={cn(cell, "font-semibold text-red-800 dark:text-red-400")}>
            {stock.monthSales}
          </td>,
          <td key={`${warehouse.id}-order`} className={cn("px-3 py-2 text-right", color?.row)}>
            <Input
              type="number"
              min={0}
              value={orderValues?.[warehouse.id] ?? ""}
              onChange={(e) => onOrderChange(variantId, warehouse.id, e.target.value)}
              className="ml-auto h-9 w-20 border-foreground/15 bg-background text-right"
              placeholder="0"
            />
          </td>,
        ];
      })}
      <td className="py-2 pl-4 text-xs text-muted-foreground">
        <p className="truncate">{row.variant.sku ?? "—"}</p>
        <p className="truncate">{row.variant.barcode ?? "—"}</p>
      </td>
      <td className="py-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          title={hidden ? "Покажи" : "Скрий"}
          onClick={() => (hidden ? onUnhide(variantId) : onHide(variantId))}
        >
          {hidden ? (
            <Eye className="size-4 text-muted-foreground" />
          ) : (
            <EyeOff className="size-4 text-muted-foreground" />
          )}
        </Button>
      </td>
    </tr>
  );
});
