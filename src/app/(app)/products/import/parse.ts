export interface ParsedVariantRow {
  size: string | null;
  sku: string | null;
  barcode: string | null;
  missingSkuAndBarcode: boolean;
}

export interface ParsedProductGroup {
  key: string;
  name: string;
  brand: string | null;
  tags: string[];
  purchasePrice: number | null;
  note: string | null;
  imageSrcs: string[];
  variants: ParsedVariantRow[];
}

export interface RecognizedColumns {
  title: string | null;
  sku: string | null;
  barcode: string | null;
  size: string | null;
  vendor: string | null;
  tags: string | null;
  imageSrc: string | null;
  purchasePrice: string | null;
}

type Row = Record<string, string>;

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase();
}

export function detectColumns(headers: string[]): RecognizedColumns {
  const find = (matcher: (h: string) => boolean) => headers.find((h) => matcher(normalizeHeader(h))) ?? null;

  return {
    title: find((h) => h === "title" || h === "product title"),
    sku: find((h) => h === "variant sku" || h === "sku"),
    barcode: find((h) => h === "variant barcode" || h === "barcode"),
    size: find((h) => h === "option1 value" || h === "size"),
    vendor: find((h) => h === "vendor" || h === "brand"),
    tags: find((h) => h === "tags"),
    imageSrc: find((h) => h === "image src" || h === "image url" || h === "image"),
    purchasePrice: find(
      (h) => h.includes("purchase price") || h === "cost per item" || h === "purchase_price"
    ),
  };
}

function cell(row: Row, col: string | null): string {
  if (!col) return "";
  return (row[col] ?? "").toString().trim();
}

export function parseRowsIntoGroups(rows: Row[], columns: RecognizedColumns): ParsedProductGroup[] {
  const handleCol = Object.keys(rows[0] ?? {}).find((h) => normalizeHeader(h) === "handle") ?? null;

  const groups = new Map<string, ParsedProductGroup>();
  let lastKey: string | null = null;

  rows.forEach((row, index) => {
    const title = cell(row, columns.title);
    const handle = handleCol ? cell(row, handleCol) : "";
    const key = handle || title || `row-${index}`;

    let group = groups.get(key);
    if (!group && (title || handle)) {
      const tagsRaw = cell(row, columns.tags);
      group = {
        key,
        name: title || key,
        brand: cell(row, columns.vendor) || null,
        tags: tagsRaw
          ? Array.from(new Set(tagsRaw.split(",").map((t) => t.trim()).filter(Boolean)))
          : [],
        purchasePrice: null,
        note: null,
        imageSrcs: [],
        variants: [],
      };
      groups.set(key, group);
      lastKey = key;
    }

    // Rows without a title/handle (continuation rows in some exports) attach to the previous group.
    const target = group ?? (lastKey ? groups.get(lastKey) : undefined);
    if (!target) return;

    const sku = cell(row, columns.sku) || null;
    const barcode = cell(row, columns.barcode) || null;
    const rawSize = cell(row, columns.size);
    // Shopify's placeholder for products without real variant options --
    // treat it the same as "no size" rather than showing it as a value.
    const size = rawSize && rawSize.toLowerCase() !== "default title" ? rawSize : null;
    const priceRaw = cell(row, columns.purchasePrice);
    const rowPrice = priceRaw ? Number(priceRaw.replace(",", ".")) : null;
    if (target.purchasePrice == null && rowPrice != null && !Number.isNaN(rowPrice)) {
      target.purchasePrice = rowPrice;
    }
    const imageSrc = cell(row, columns.imageSrc);

    if (imageSrc && !target.imageSrcs.includes(imageSrc)) {
      target.imageSrcs.push(imageSrc);
    }

    if (sku || barcode) {
      target.variants.push({ size, sku, barcode, missingSkuAndBarcode: false });
    } else if (size) {
      // A size row with no identifiers at all -- still counts as a "missing SKU/Barcode" row.
      target.variants.push({ size, sku: null, barcode: null, missingSkuAndBarcode: true });
    }
  });

  return Array.from(groups.values());
}

export interface ExistingCatalogEntry {
  sku: string | null;
  barcode: string | null;
  name: string;
}

export function isGroupExisting(group: ParsedProductGroup, existing: ExistingCatalogEntry[]): boolean {
  const skuSet = new Set(existing.map((e) => e.sku?.toLowerCase()).filter(Boolean));
  const barcodeSet = new Set(existing.map((e) => e.barcode?.toLowerCase()).filter(Boolean));
  const nameSet = new Set(existing.map((e) => e.name.toLowerCase()));

  const hasIdMatch = group.variants.some(
    (v) => (v.sku && skuSet.has(v.sku.toLowerCase())) || (v.barcode && barcodeSet.has(v.barcode.toLowerCase()))
  );
  if (hasIdMatch) return true;

  return nameSet.has(group.name.toLowerCase());
}

export interface ImportPreviewStats {
  totalGroups: number;
  toCreate: number;
  existing: number;
  withoutImage: number;
  rowsMissingSkuBarcode: number;
}

export function computePreviewStats(
  groups: ParsedProductGroup[],
  existing: ExistingCatalogEntry[]
): ImportPreviewStats {
  let toCreate = 0;
  let existingCount = 0;
  let withoutImage = 0;
  let rowsMissingSkuBarcode = 0;

  for (const g of groups) {
    if (isGroupExisting(g, existing)) {
      existingCount++;
    } else {
      toCreate++;
      if (g.imageSrcs.length === 0) withoutImage++;
    }
    rowsMissingSkuBarcode += g.variants.filter((v) => v.missingSkuAndBarcode).length;
  }

  return {
    totalGroups: groups.length,
    toCreate,
    existing: existingCount,
    withoutImage,
    rowsMissingSkuBarcode,
  };
}
