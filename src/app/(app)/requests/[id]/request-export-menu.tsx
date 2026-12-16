"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Images,
  LayoutGrid,
  ListPlus,
  Loader2,
  PackagePlus,
  Rows3,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney } from "@/lib/format";
import { calculateRequestTotals, SERVICE_FEE_PER_UNIT } from "@/lib/pricing";
import { productImagePublicUrl } from "@/lib/storage";
import { compareSizes, normalizeSizeLabel } from "@/lib/sizes";
import { createClient } from "@/lib/supabase/client";
import type { RequestItem, RequestRow, RequestVersion, Warehouse } from "@/lib/supabase/types";

type CategoryDimensions = {
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  weight_kg: number | null;
};

// "create"     -- new-product sheet, only the products marked as new
// "create-all" -- same sheet, but every product in the request
// "import"     -- "Заявка за склад": SKU + quantity for each line
type WarehouseExportKind = "create" | "create-all" | "import";

// Dialog value meaning "every warehouse on the request".
const ALL_WAREHOUSES = "__all__";

const WAREHOUSE_KIND_TITLE: Record<WarehouseExportKind, string> = {
  create: "Нови продукти за склад",
  "create-all": "Всички продукти за склад",
  import: "Заявка за склад",
};

// Downloaded files use snake_case English names, e.g.
// warehouse_1_croatia_product_create_new_58.xlsx
const WAREHOUSE_KIND_FILE: Record<WarehouseExportKind, string> = {
  create: "product_create_new",
  "create-all": "product_create_all",
  import: "stock_import",
};

function fileSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function warehouseExportFilename(
  kind: WarehouseExportKind,
  warehouse: Warehouse | null,
  requestNumber: number
): string {
  const parts = ["warehouse", warehouse ? fileSlug(warehouse.name) : "", WAREHOUSE_KIND_FILE[kind], String(requestNumber)];
  return parts.filter(Boolean).join("_");
}

// Groups rows by product number first (matching the on-screen order), then by
// warehouse (so each warehouse's sizes stay together), then orders same-
// product-and-warehouse variants by size (S, M, L, ...) instead of insertion order.
function compareItems(a: RequestItem, b: RequestItem): number {
  if (a.product_number !== b.product_number) return a.product_number - b.product_number;
  const wa = a.warehouse_name ?? "";
  const wb = b.warehouse_name ?? "";
  if (wa !== wb) return wa.localeCompare(wb, "bg");
  return compareSizes(a.size, b.size);
}

const SHEET_COLS = 5;
const SHEET_ROWS = 2;
const PER_SHEET = SHEET_COLS * SHEET_ROWS;
const TILE_W = 320;
const TILE_H = 400;
const TILE_GAP = 24;
const LABEL_BAR_H = 48;
const HEADER_H = 60;

type PickingGroup = {
  number: number;
  warehouseName: string | null;
  imagePath: string | null;
  quantity: number;
};

// Keyed by (product_number, warehouse) so the same product ordered for two
// warehouses becomes two separate tiles/images instead of one merged tile.
function buildPickingGroups(items: RequestItem[]): PickingGroup[] {
  const map = new Map<string, PickingGroup>();
  for (const item of items) {
    const key = `${item.product_number}:${item.warehouse_id ?? ""}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      map.set(key, {
        number: item.product_number,
        warehouseName: item.warehouse_name,
        imagePath: item.image_path,
        quantity: item.quantity,
      });
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.number !== b.number) return a.number - b.number;
    return (a.warehouseName ?? "").localeCompare(b.warehouseName ?? "", "bg");
  });
}

// Same tiles, but summed across warehouses -- one tile per product with its
// combined total, for when you just need "how many of each product" rather
// than the per-warehouse breakdown.
function buildPickingGroupsTotal(items: RequestItem[]): PickingGroup[] {
  const map = new Map<number, PickingGroup>();
  for (const item of items) {
    const existing = map.get(item.product_number);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      map.set(item.product_number, {
        number: item.product_number,
        warehouseName: null,
        imagePath: item.image_path,
        quantity: item.quantity,
      });
    }
  }
  return [...map.values()].sort((a, b) => a.number - b.number);
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function drawPickingSheet(
  chunk: PickingGroup[],
  requestNumber: number,
  sheetIndex: number,
  sheetCount: number
): Promise<Blob | null> {
  const sheetW = SHEET_COLS * TILE_W + (SHEET_COLS + 1) * TILE_GAP;
  const sheetH = HEADER_H + SHEET_ROWS * TILE_H + (SHEET_ROWS + 1) * TILE_GAP;
  const canvas = document.createElement("canvas");
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sheetW, sheetH);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 26px sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `Заявка №${requestNumber} — Лист ${sheetIndex + 1}/${sheetCount}`,
    TILE_GAP,
    HEADER_H / 2
  );

  for (let i = 0; i < chunk.length; i++) {
    const g = chunk[i];
    const col = i % SHEET_COLS;
    const row = Math.floor(i / SHEET_COLS);
    const x = TILE_GAP + col * (TILE_W + TILE_GAP);
    const y = HEADER_H + TILE_GAP + row * (TILE_H + TILE_GAP);
    const imgY = y + LABEL_BAR_H;
    const imgH = TILE_H - LABEL_BAR_H * 2;

    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, TILE_W, TILE_H);

    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(x, imgY, TILE_W, imgH);

    const url = g.imagePath ? productImagePublicUrl(g.imagePath) : null;
    if (url) {
      const img = await loadImage(url);
      if (img) {
        const scale = Math.min(TILE_W / img.width, imgH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, x + (TILE_W - dw) / 2, imgY + (imgH - dh) / 2, dw, dh);
      }
    }

    ctx.fillStyle = "#111827";
    ctx.fillRect(x, y, TILE_W, LABEL_BAR_H);
    const bottomY = y + TILE_H - LABEL_BAR_H;
    ctx.fillRect(x, bottomY, TILE_W, LABEL_BAR_H);

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = g.warehouseName ? `№${g.number} (${g.warehouseName})` : `№${g.number}`;
    ctx.font = g.warehouseName ? "bold 18px sans-serif" : "bold 24px sans-serif";
    ctx.fillText(label, x + TILE_W / 2, y + LABEL_BAR_H / 2);
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(`x${g.quantity}`, x + TILE_W / 2, bottomY + LABEL_BAR_H / 2);
  }

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

const PRODUCT_IMAGE_SIZE = 1000;

async function drawProductImage(group: PickingGroup): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = PRODUCT_IMAGE_SIZE;
  canvas.height = PRODUCT_IMAGE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_SIZE);

  const url = group.imagePath ? productImagePublicUrl(group.imagePath) : null;
  if (url) {
    const img = await loadImage(url);
    if (img) {
      const scale = Math.min(PRODUCT_IMAGE_SIZE / img.width, PRODUCT_IMAGE_SIZE / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (PRODUCT_IMAGE_SIZE - dw) / 2, (PRODUCT_IMAGE_SIZE - dh) / 2, dw, dh);
    }
  }

  // Label sits slightly below the image's center, on its own contrast chip so
  // it stays legible regardless of what's underneath it.
  const label = group.warehouseName ? `№${group.number} — ${group.warehouseName}` : `№${group.number}`;
  let fontSize = 64;
  ctx.font = `bold ${fontSize}px sans-serif`;
  let textWidth = ctx.measureText(label).width;
  if (textWidth > PRODUCT_IMAGE_SIZE - 80) {
    fontSize = 44;
    ctx.font = `bold ${fontSize}px sans-serif`;
    textWidth = ctx.measureText(label).width;
  }
  const paddingX = 32;
  const paddingY = 20;
  const boxW = textWidth + paddingX * 2;
  const boxH = fontSize + paddingY * 2;
  const boxX = (PRODUCT_IMAGE_SIZE - boxW) / 2;
  const boxY = PRODUCT_IMAGE_SIZE * 0.75 - boxH / 2;
  const r = 16;

  ctx.fillStyle = "rgba(17, 24, 39, 0.85)";
  ctx.beginPath();
  ctx.moveTo(boxX + r, boxY);
  ctx.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + boxH, r);
  ctx.arcTo(boxX + boxW, boxY + boxH, boxX, boxY + boxH, r);
  ctx.arcTo(boxX, boxY + boxH, boxX, boxY, r);
  ctx.arcTo(boxX, boxY, boxX + boxW, boxY, r);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, PRODUCT_IMAGE_SIZE / 2, boxY + boxH / 2);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

function buildRows(items: RequestItem[], isAdmin: boolean) {
  return [...items]
    .sort(compareItems)
    .map((i) => {
      const row: Record<string, string | number> = {
        "№": i.product_number,
        Продукт: i.product_name,
        Склад: i.warehouse_name ?? "—",
      };
      if (isAdmin) row["Нов"] = i.is_new ? "NEW" : "";
      if (isAdmin) row["SKU"] = i.sku ?? "";
      row["Barcode"] = i.barcode ?? "";
      row["Размер"] = normalizeSizeLabel(i.size);
      row["Бройки"] = i.quantity;
      row["Покупна цена"] = i.unit_price;
      row["Обща стойност"] = Number((i.quantity * i.unit_price).toFixed(2));
      return row;
    });
}

function buildExpandedRows(items: RequestItem[], isAdmin: boolean) {
  const rows: Record<string, string | number>[] = [];
  for (const i of [...items].sort(compareItems)) {
    for (let unit = 0; unit < i.quantity; unit++) {
      const row: Record<string, string | number> = {
        "№": i.product_number,
        Продукт: i.product_name,
        Склад: i.warehouse_name ?? "—",
      };
      if (isAdmin) row["Нов"] = i.is_new ? "NEW" : "";
      if (isAdmin) row["SKU"] = i.sku ?? "";
      row["Barcode"] = i.barcode ?? "";
      row["Размер"] = normalizeSizeLabel(i.size);
      row["Бройки"] = 1;
      rows.push(row);
    }
  }
  return rows;
}

function buildSummaryRows(items: RequestItem[], isAdmin: boolean) {
  const { subtotal, fee, total, totalQuantity } = calculateRequestTotals(items);
  const blank: Record<string, string> = { "№": "", Склад: "" };
  if (isAdmin) blank["Нов"] = "";
  if (isAdmin) blank["SKU"] = "";
  blank["Barcode"] = "";
  blank["Размер"] = "";
  blank["Бройки"] = "";
  blank["Покупна цена"] = "";
  return [
    { ...blank, Продукт: "Обща стойност (продукти)", "Обща стойност": Number(subtotal.toFixed(2)) },
    {
      ...blank,
      Продукт: `Такса ($${SERVICE_FEE_PER_UNIT.toFixed(2)} × ${totalQuantity} бр.)`,
      "Обща стойност": Number(fee.toFixed(2)),
    },
    { ...blank, Продукт: "Обща стойност с такса", "Обща стойност": Number(total.toFixed(2)) },
  ];
}

/** One menu row: icon, a plain-language title and a one-line explanation. */
function ExportItem({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <DropdownMenuItem onClick={onClick} className="items-start gap-2.5 py-1.5">
      <span className="mt-0.5 text-muted-foreground">{icon}</span>
      <span className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </span>
    </DropdownMenuItem>
  );
}

export function RequestExportMenu({
  request,
  version,
  items: rawItems,
  isAdmin,
}: {
  request: RequestRow;
  version: RequestVersion;
  items: RequestItem[];
  isAdmin: boolean;
}) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  // The warehouse name on each item is a snapshot from when it was added, so
  // a later rename in Settings wouldn't show up here otherwise -- resolve it
  // live by id before anything below reads item.warehouse_name.
  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("warehouses")
      .select("*")
      .then(({ data }) => setWarehouses((data as Warehouse[]) ?? []));
  }, []);

  const items = useMemo(() => {
    if (warehouses.length === 0) return rawItems;
    const nameById = new Map(warehouses.map((w) => [w.id, w.name]));
    return rawItems.map((i) =>
      i.warehouse_id && nameById.has(i.warehouse_id)
        ? { ...i, warehouse_name: nameById.get(i.warehouse_id)! }
        : i
    );
  }, [rawItems, warehouses]);

  // Which warehouses actually appear on this request's items -- old requests
  // predating the warehouse feature have none, so they skip the picker below
  // and export straight away with no warehouse in the filename.
  const usedWarehouses = useMemo(() => {
    const ids = new Set(items.map((i) => i.warehouse_id).filter((id): id is string => !!id));
    return warehouses.filter((w) => ids.has(w.id)).sort((a, b) => a.sort_order - b.sort_order);
  }, [items, warehouses]);

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingSheets, setIsExportingSheets] = useState(false);
  const [isExportingSheetsTotal, setIsExportingSheetsTotal] = useState(false);
  const [isExportingProductImages, setIsExportingProductImages] = useState(false);
  const [isExportingExpanded, setIsExportingExpanded] = useState(false);
  const [warehouseExportKind, setWarehouseExportKind] = useState<WarehouseExportKind | null>(null);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(null);
  const [isExportingWarehouse, setIsExportingWarehouse] = useState(false);
  const fileBase = `Request ${request.request_number} (v${version.version_number})`;

  function openWarehouseExport(kind: WarehouseExportKind) {
    if (usedWarehouses.length >= 2) {
      setSelectedWarehouseId(ALL_WAREHOUSES);
      setWarehouseExportKind(kind);
    } else {
      runWarehouseExport(kind, usedWarehouses[0] ?? null);
    }
  }

  // target: one warehouse, null (request predates warehouses -- everything),
  // or ALL_WAREHOUSES: one file per warehouse, delivered together in a zip.
  async function runWarehouseExport(kind: WarehouseExportKind, target: Warehouse | typeof ALL_WAREHOUSES | null) {
    setIsExportingWarehouse(true);
    try {
      const targets: (Warehouse | null)[] = target === ALL_WAREHOUSES ? usedWarehouses : [target];
      const pick = (warehouse: Warehouse | null) =>
        items
          .filter((i) => {
            if (warehouse && i.warehouse_id !== warehouse.id) return false;
            if (kind === "create" && !i.is_new) return false;
            return true;
          })
          .sort(compareItems);
      const perTarget = targets.map((warehouse) => ({ warehouse, matches: pick(warehouse) })).filter((t) => t.matches.length > 0);
      if (perTarget.length === 0) {
        toast.error(kind === "create" ? "Няма продукти, маркирани като нови." : "Няма продукти за експорт.");
        return;
      }

      const XLSX = await import("xlsx");

      // Products don't have a category_id column -- category membership is
      // computed from tags matching a category's tag_rules (same as the
      // Категории page), so dimensions are looked up the same way.
      const dimsByProductId = new Map<string, CategoryDimensions>();
      if (kind !== "import") {
        const productIds = [
          ...new Set(perTarget.flatMap((t) => t.matches.map((i) => i.product_id)).filter((id): id is string => !!id)),
        ];
        if (productIds.length > 0) {
          const supabase = createClient();
          const [{ data: prodRows }, { data: catRows }] = await Promise.all([
            supabase.from("products").select("id, tags").in("id", productIds),
            supabase.from("categories").select("tag_rules, length_cm, width_cm, height_cm, weight_kg"),
          ]);
          const categories = catRows ?? [];
          for (const p of prodRows ?? []) {
            const tagSet = new Set((p.tags as string[]) ?? []);
            const match = categories.find(
              (c) =>
                (c.tag_rules as string[]).some((t) => tagSet.has(t)) &&
                (c.length_cm != null || c.width_cm != null || c.height_cm != null || c.weight_kg != null)
            );
            if (match) dimsByProductId.set(p.id, match);
          }
        }
      }

      // Written as text (not a numeric cell) so Excel always shows a "."
      // decimal separator, regardless of the file's or Excel's own locale
      // -- a numeric cell would otherwise redisplay 0.3 as "0,3" under a
      // Bulgarian locale.
      const dimStr = (n: number | null | undefined) => (n == null ? "" : String(n));
      const buildWorkbook = (matches: RequestItem[]) => {
        const wb = XLSX.utils.book_new();
        const rows =
          kind === "import"
            ? matches.map((i) => ({
                "Product/SKU": i.sku ?? "",
                "Number of products": i.quantity,
              }))
            : matches.map((i) => {
                const dims = i.product_id ? dimsByProductId.get(i.product_id) : undefined;
                return {
                  name: i.product_name,
                  barcode: i.barcode ?? "",
                  description: "",
                  "length (cm)": dimStr(dims?.length_cm),
                  "width (cm)": dimStr(dims?.width_cm),
                  "height (cm)": dimStr(dims?.height_cm),
                  "weight (kg)": dimStr(dims?.weight_kg),
                  "reference number": i.sku ?? "",
                };
              });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Sheet1");
        return wb;
      };

      if (perTarget.length === 1) {
        const [{ warehouse, matches }] = perTarget;
        XLSX.writeFile(
          buildWorkbook(matches),
          `${warehouseExportFilename(kind, warehouse, request.request_number)}.xlsx`
        );
      } else {
        const JSZip = (await import("jszip")).default;
        const zip = new JSZip();
        for (const { warehouse, matches } of perTarget) {
          const data = XLSX.write(buildWorkbook(matches), { type: "array", bookType: "xlsx" });
          zip.file(`${warehouseExportFilename(kind, warehouse, request.request_number)}.xlsx`, data);
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `warehouse_all_${WAREHOUSE_KIND_FILE[kind]}_${request.request_number}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setWarehouseExportKind(null);
    } catch {
      toast.error("Грешка при генериране на файла.");
    } finally {
      setIsExportingWarehouse(false);
    }
  }

  async function exportExcel() {
    const XLSX = await import("xlsx");
    const rows = [...buildRows(items, isAdmin), ...buildSummaryRows(items, isAdmin)];
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Заявка");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  }

  async function exportCsv() {
    const XLSX = await import("xlsx");
    const rows = [...buildRows(items, isAdmin), ...buildSummaryRows(items, isAdmin)];
    const sheet = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(sheet);
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileBase}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function exportPdf() {
    setIsExportingPdf(true);
    try {
      const { pdf, Document, Page, Text, View, StyleSheet, Font } = await import(
        "@react-pdf/renderer"
      );

      const styles = StyleSheet.create({
        page: { padding: 24, fontSize: 9 },
        title: { fontSize: 14, marginBottom: 4, fontWeight: 700 },
        subtitle: { fontSize: 9, marginBottom: 12, color: "#666" },
        row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#e5e5e5", paddingVertical: 4 },
        rowNew: { backgroundColor: "#dbeafe" },
        headerRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#000", paddingVertical: 4, fontWeight: 700 },
        cellNum: { width: "6%" },
        cellNew: { width: "6%" },
        cellWarehouse: { width: "10%" },
        cellBarcode: { width: "16%" },
        cellSize: { width: "8%" },
        cellQty: { width: "8%", textAlign: "right" },
        cellPrice: { width: "10%", textAlign: "right" },
        cellTotal: { width: "10%", textAlign: "right" },
        summary: { marginTop: 4, fontSize: 10, textAlign: "right", color: "#666" },
        total: { marginTop: 4, fontSize: 11, fontWeight: 700, textAlign: "right" },
      });

      void Font;
      const sortedItems = [...items].sort(compareItems);
      const rows = buildRows(items, isAdmin);
      const { subtotal, fee, total, totalQuantity } = calculateRequestTotals(items);
      const cellNameWidth = isAdmin ? "14%" : "26%";
      const cellSkuWidth = "12%";

      const doc = (
        <Document>
          <Page size="A4" style={styles.page}>
            <Text style={styles.title}>
              Заявка №{request.request_number} — {version.name}
            </Text>
            <Text style={styles.subtitle}>
              Версия {version.version_number} · Бюджет {formatMoney(version.budget)}
            </Text>
            <View style={styles.headerRow}>
              <Text style={styles.cellNum}>№</Text>
              {isAdmin && <Text style={styles.cellNew}>Нов</Text>}
              <Text style={{ width: cellNameWidth }}>Продукт</Text>
              <Text style={styles.cellWarehouse}>Склад</Text>
              {isAdmin && <Text style={{ width: cellSkuWidth }}>SKU</Text>}
              <Text style={styles.cellBarcode}>Barcode</Text>
              <Text style={styles.cellSize}>Размер</Text>
              <Text style={styles.cellQty}>Бройки</Text>
              <Text style={styles.cellPrice}>Цена</Text>
              <Text style={styles.cellTotal}>Общо</Text>
            </View>
            {rows.map((r, i) => (
              <View style={sortedItems[i]?.is_new && isAdmin ? [styles.row, styles.rowNew] : styles.row} key={i}>
                <Text style={styles.cellNum}>{r["№"]}</Text>
                {isAdmin && <Text style={styles.cellNew}>{r["Нов"]}</Text>}
                <Text style={{ width: cellNameWidth }}>{r["Продукт"]}</Text>
                <Text style={styles.cellWarehouse}>{r["Склад"]}</Text>
                {isAdmin && <Text style={{ width: cellSkuWidth }}>{r["SKU"]}</Text>}
                <Text style={styles.cellBarcode}>{r["Barcode"]}</Text>
                <Text style={styles.cellSize}>{r["Размер"]}</Text>
                <Text style={styles.cellQty}>{r["Бройки"]}</Text>
                <Text style={styles.cellPrice}>{formatMoney(Number(r["Покупна цена"]))}</Text>
                <Text style={styles.cellTotal}>{formatMoney(Number(r["Обща стойност"]))}</Text>
              </View>
            ))}
            <Text style={styles.summary}>Обща стойност (продукти): {formatMoney(subtotal)}</Text>
            <Text style={styles.summary}>
              Такса (${SERVICE_FEE_PER_UNIT.toFixed(2)} × {totalQuantity} бр.): {formatMoney(fee)}
            </Text>
            <Text style={styles.total}>Обща стойност с такса: {formatMoney(total)}</Text>
          </Page>
        </Document>
      );

      const blob = await pdf(doc).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Грешка при генериране на PDF.");
    } finally {
      setIsExportingPdf(false);
    }
  }

  async function runPickingSheetsExport(
    groups: PickingGroup[],
    setBusy: (v: boolean) => void,
    label: string
  ) {
    setBusy(true);
    try {
      if (groups.length === 0) {
        toast.error("Няма продукти за експорт.");
        return;
      }
      const chunks: PickingGroup[][] = [];
      for (let i = 0; i < groups.length; i += PER_SHEET) {
        chunks.push(groups.slice(i, i + PER_SHEET));
      }

      const pngBlobs: Blob[] = [];
      for (let s = 0; s < chunks.length; s++) {
        const blob = await drawPickingSheet(chunks[s], request.request_number, s, chunks.length);
        if (blob) pngBlobs.push(blob);
      }
      if (pngBlobs.length === 0) {
        toast.error("Грешка при генериране на изображенията.");
        return;
      }

      if (pngBlobs.length === 1) {
        const url = URL.createObjectURL(pngBlobs[0]);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${fileBase} - ${label}.png`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const JSZip = (await import("jszip")).default;
        const zip = new JSZip();
        pngBlobs.forEach((blob, i) => {
          zip.file(`${fileBase} - ${label} ${i + 1}.png`, blob);
        });
        const zipBlob = await zip.generateAsync({ type: "blob" });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${fileBase} - ${label}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      toast.error("Грешка при генериране на изображенията.");
    } finally {
      setBusy(false);
    }
  }

  function exportPickingSheets() {
    return runPickingSheetsExport(buildPickingGroups(items), setIsExportingSheets, "Picking sheet by warehouse");
  }

  function exportPickingSheetsTotal() {
    return runPickingSheetsExport(buildPickingGroupsTotal(items), setIsExportingSheetsTotal, "Picking sheet total");
  }

  function productImageName(number: number, warehouseName: string | null): string {
    return `${fileBase} - Product ${number}${warehouseName ? ` - ${warehouseName}` : ""}`;
  }

  async function exportProductImages() {
    setIsExportingProductImages(true);
    try {
      const groups = buildPickingGroupsTotal(items);
      if (groups.length === 0) {
        toast.error("Няма продукти за експорт.");
        return;
      }

      const blobs: { number: number; warehouseName: string | null; blob: Blob }[] = [];
      for (const g of groups) {
        const blob = await drawProductImage(g);
        if (blob) blobs.push({ number: g.number, warehouseName: g.warehouseName, blob });
      }
      if (blobs.length === 0) {
        toast.error("Грешка при генериране на изображенията.");
        return;
      }

      if (blobs.length === 1) {
        const url = URL.createObjectURL(blobs[0].blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${productImageName(blobs[0].number, blobs[0].warehouseName)}.png`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const JSZip = (await import("jszip")).default;
        const zip = new JSZip();
        blobs.forEach(({ number, warehouseName, blob }) => {
          zip.file(`${productImageName(number, warehouseName)}.png`, blob);
        });
        const zipBlob = await zip.generateAsync({ type: "blob" });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${fileBase} - Product images.zip`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      toast.error("Грешка при генериране на изображенията.");
    } finally {
      setIsExportingProductImages(false);
    }
  }

  async function exportExpandedExcel() {
    setIsExportingExpanded(true);
    try {
      const rows = buildExpandedRows(items, isAdmin);
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, "Таблица за принтер");
      XLSX.writeFile(wb, `${fileBase} - Printer table.xlsx`);
    } finally {
      setIsExportingExpanded(false);
    }
  }

  const isBusy =
    isExportingPdf ||
    isExportingSheets ||
    isExportingSheetsTotal ||
    isExportingProductImages ||
    isExportingExpanded ||
    isExportingWarehouse;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={isBusy}>
          {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Експорт
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Заявката като документ</DropdownMenuLabel>
        <ExportItem
          icon={<FileSpreadsheet className="size-4" />}
          title="Excel таблица"
          description="Всички редове с цени и общи суми."
          onClick={exportExcel}
        />
        <ExportItem
          icon={<FileText className="size-4" />}
          title="PDF за печат"
          description="Подредена заявка с общите суми най-долу."
          onClick={exportPdf}
        />
        <ExportItem
          icon={<FileSpreadsheet className="size-4" />}
          title="CSV"
          description="Същата таблица, за други програми."
          onClick={exportCsv}
        />
        <ExportItem
          icon={<Rows3 className="size-4" />}
          title="Таблица за принтер (Excel)"
          description="Всяка бройка на отделен ред — продукт от 3 бр. излиза на 3 реда."
          onClick={exportExpandedExcel}
        />

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Снимки и колажи</DropdownMenuLabel>
        <ExportItem
          icon={<LayoutGrid className="size-4" />}
          title="Колаж за товарене — по склад (PNG)"
          description="Снимки с № и бройка, подредени по склад."
          onClick={exportPickingSheets}
        />
        <ExportItem
          icon={<LayoutGrid className="size-4" />}
          title="Колаж за товарене — общо (PNG)"
          description="Една снимка на продукт, с бройките от складовете събрани."
          onClick={exportPickingSheetsTotal}
        />
        <ExportItem
          icon={<Images className="size-4" />}
          title="Снимки на продуктите (PNG)"
          description="По една квадратна снимка с номера на продукта."
          onClick={exportProductImages}
        />

        <DropdownMenuSeparator />
        <DropdownMenuLabel className="flex items-center gap-1.5">
          <WarehouseIcon className="size-3.5" />
          Таблици за склада (Warehouse)
        </DropdownMenuLabel>
        <ExportItem
          icon={<PackagePlus className="size-4" />}
          title="Нови продукти за склад"
          description="За създаване в склада — само продуктите, маркирани като „Нов“."
          onClick={() => openWarehouseExport("create")}
        />
        <ExportItem
          icon={<ListPlus className="size-4" />}
          title="Всички продукти за склад"
          description="Същата таблица за създаване, но с всички продукти от заявката."
          onClick={() => openWarehouseExport("create-all")}
        />
        <ExportItem
          icon={<FileSpreadsheet className="size-4" />}
          title="Заявка за склад"
          description="SKU и бройки за всеки ред от заявката."
          onClick={() => openWarehouseExport("import")}
        />
      </DropdownMenuContent>

      <Dialog open={warehouseExportKind !== null} onOpenChange={(o) => !o && setWarehouseExportKind(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {warehouseExportKind ? `${WAREHOUSE_KIND_TITLE[warehouseExportKind]} — за кой склад?` : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Склад</Label>
            <Select value={selectedWarehouseId ?? undefined} onValueChange={setSelectedWarehouseId}>
              <SelectTrigger>
                <SelectValue placeholder="Избери склад" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_WAREHOUSES}>Всички складове (отделен файл за всеки)</SelectItem>
                {usedWarehouses.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWarehouseExportKind(null)}>
              Отказ
            </Button>
            <Button
              disabled={!selectedWarehouseId || isExportingWarehouse}
              onClick={() => {
                if (!warehouseExportKind) return;
                const target =
                  selectedWarehouseId === ALL_WAREHOUSES
                    ? ALL_WAREHOUSES
                    : (usedWarehouses.find((w) => w.id === selectedWarehouseId) ?? null);
                runWarehouseExport(warehouseExportKind, target);
              }}
            >
              {isExportingWarehouse ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Експортирай
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DropdownMenu>
  );
}
