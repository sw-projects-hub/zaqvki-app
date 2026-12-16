export type InventoryFileKind = "warehouse" | "incoming";

export interface InventoryColumns {
  sku: string | null;
  product: string | null;
  barcode: string | null;
  quantity: string | null;
  virtual: string | null;
  packed: string | null;
  toPack: string | null;
}

type Row = Record<string, string | number>;

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase();
}

export function detectInventoryColumns(headers: string[], kind: InventoryFileKind): InventoryColumns {
  const find = (matcher: (h: string) => boolean) => headers.find((h) => matcher(normalizeHeader(h))) ?? null;

  const sku =
    kind === "warehouse"
      ? find((h) => h === "код на продукта" || h === "sku")
      : find((h) => h === "реф. номер" || h === "реф номер" || h === "sku");

  const quantity =
    kind === "warehouse"
      ? find((h) => h === "налично к-во" || h === "наличност" || h === "available")
      : find((h) => h === "количество" || h === "кол-во" || h === "qty" || h === "quantity");

  return {
    sku,
    product: find((h) => h === "продукт" || h === "product" || h === "наименование"),
    barcode: find((h) => h === "баркод" || h === "barcode"),
    quantity,
    // Warehouse exports include placeholder "virtual" SKUs (bundles, etc.)
    // that don't correspond to real stock -- skip them at parse time.
    virtual: kind === "warehouse" ? find((h) => h === "виртуален продукт") : null,
    // Both feed "Продажби от началото на месеца" (their sum) -- optional, an
    // export without them just yields 0.
    packed: kind === "warehouse" ? find((h) => h === "опаковано к-во") : null,
    toPack: kind === "warehouse" ? find((h) => h === "за опаковане") : null,
  };
}

export interface ParsedInventoryRow {
  sku: string;
  barcode: string | null;
  productName: string | null;
  quantity: number;
  monthSales: number;
}

function toInt(raw: string): number {
  if (!raw) return 0;
  const n = Math.round(Number(raw.replace(",", ".")));
  return Number.isNaN(n) ? 0 : n;
}

function cell(row: Row, col: string | null): string {
  if (!col) return "";
  return (row[col] ?? "").toString().trim();
}

export function parseInventoryRows(rows: Row[], columns: InventoryColumns): ParsedInventoryRow[] {
  const result: ParsedInventoryRow[] = [];
  for (const row of rows) {
    const sku = cell(row, columns.sku);
    if (!sku) continue;

    if (columns.virtual) {
      const virtual = cell(row, columns.virtual).toLowerCase();
      if (virtual === "да" || virtual === "yes" || virtual === "true") continue;
    }

    const quantityRaw = cell(row, columns.quantity).replace(",", ".");
    const quantity = quantityRaw ? Math.round(Number(quantityRaw)) : 0;

    result.push({
      sku,
      barcode: cell(row, columns.barcode) || null,
      productName: cell(row, columns.product) || null,
      quantity: Number.isNaN(quantity) ? 0 : quantity,
      monthSales: toInt(cell(row, columns.packed)) + toInt(cell(row, columns.toPack)),
    });
  }
  return result;
}
