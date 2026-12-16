import { compareSizes } from "@/lib/sizes";
import type {
  InventoryUpload,
  InventoryUploadItem,
  ProductCatalogRow,
  VariantSummary,
} from "@/lib/supabase/types";

export interface WarehouseStock {
  warehouseQty: number;
  incomingQty: number;
  totalQty: number;
  monthSales: number;
}

export const EMPTY_STOCK: WarehouseStock = { warehouseQty: 0, incomingQty: 0, totalQty: 0, monthSales: 0 };

export interface InventorySummaryRow {
  product: ProductCatalogRow;
  variant: VariantSummary;
  /** Stock per warehouse id. A warehouse with no uploaded data for this
   * variant has no entry (distinct from an entry of all zeros). */
  byWarehouse: Record<string, WarehouseStock>;
}

// Only SKUs that exist in our own catalog are shown -- an uploaded warehouse
// or incoming-order line with no matching product/variant is silently
// dropped, per the "само артикули, които съществуват в програмата ни" spec.
// Quantities are kept separate per warehouse (each upload belongs to one);
// one row per variant is the union across all warehouses so any variant can
// still be ordered for a warehouse that has no stock line for it yet.
export function buildInventorySummary(
  uploads: InventoryUpload[],
  items: InventoryUploadItem[],
  catalog: ProductCatalogRow[]
): InventorySummaryRow[] {
  const uploadById = new Map(uploads.map((u) => [u.id, u]));

  const catalogBySku = new Map<string, { product: ProductCatalogRow; variant: VariantSummary }>();
  for (const p of catalog) {
    for (const v of p.variants) {
      if (!v.sku) continue;
      catalogBySku.set(v.sku.trim().toLowerCase(), { product: p, variant: v });
    }
  }

  const totals = new Map<string, Record<string, WarehouseStock>>();
  for (const item of items) {
    const upload = uploadById.get(item.upload_id);
    if (!upload?.warehouse_id) continue;
    const key = item.sku.trim().toLowerCase();
    const byWarehouse = totals.get(key) ?? {};
    const entry = byWarehouse[upload.warehouse_id] ?? { ...EMPTY_STOCK };
    if (upload.type === "warehouse") {
      entry.warehouseQty += item.quantity;
      entry.monthSales += item.month_sales;
    } else {
      entry.incomingQty += item.quantity;
    }
    entry.totalQty = entry.warehouseQty + entry.incomingQty;
    byWarehouse[upload.warehouse_id] = entry;
    totals.set(key, byWarehouse);
  }

  const rows: InventorySummaryRow[] = [];
  for (const [key, byWarehouse] of totals) {
    const match = catalogBySku.get(key);
    if (!match) continue;
    rows.push({ product: match.product, variant: match.variant, byWarehouse });
  }

  rows.sort(
    (a, b) =>
      a.product.name.localeCompare(b.product.name) || compareSizes(a.variant.size, b.variant.size)
  );
  return rows;
}
