"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { normalizeSizeLabel } from "@/lib/sizes";
import { addImportedItems } from "../actions";
import type { ProductCatalogRow, Warehouse } from "@/lib/supabase/types";

type Row = Record<string, string>;

interface MatchedRow {
  productName: string;
  size: string | null;
  quantity: number;
  unitPrice: number | null;
  matched: {
    product: ProductCatalogRow;
    variant: ProductCatalogRow["variants"][number];
  } | null;
}

function normalize(v: string | undefined): string {
  return (v ?? "").toString().trim();
}

function findColumn(headers: string[], candidates: string[]): string | null {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.indexOf(c);
    if (idx !== -1) return headers[idx];
  }
  return null;
}

export function ImportItemsDialog({
  open,
  onOpenChange,
  requestId,
  versionId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  versionId: string;
}) {
  const [rows, setRows] = useState<MatchedRow[] | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState("");

  useEffect(() => {
    if (!open) return;
    const supabase = createClient();
    supabase
      .from("warehouses")
      .select("*")
      .order("sort_order")
      .then(({ data }) => {
        const list = (data as Warehouse[]) ?? [];
        setWarehouses(list);
        setWarehouseId((cur) => cur || list[0]?.id || "");
      });
  }, [open]);

  async function handleFile(file: File) {
    setIsParsing(true);
    try {
      let raw: Row[] = [];
      if (file.name.toLowerCase().endsWith(".csv")) {
        const Papa = (await import("papaparse")).default;
        const text = await file.text();
        raw = Papa.parse<Row>(text, { header: true, skipEmptyLines: true }).data;
      } else {
        const XLSX = await import("xlsx");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        raw = XLSX.utils.sheet_to_json<Row>(wb.Sheets[wb.SheetNames[0]], { defval: "" });
      }

      if (raw.length === 0) {
        toast.error("Файлът е празен.");
        return;
      }

      const headers = Object.keys(raw[0]);
      const nameCol = findColumn(headers, ["име на продукт", "продукт", "име"]);
      const skuCol = findColumn(headers, ["sku"]);
      const barcodeCol = findColumn(headers, ["barcode"]);
      const sizeCol = findColumn(headers, ["размер", "size"]);
      const qtyCol = findColumn(headers, ["бройки", "quantity", "количество"]);
      const priceCol = findColumn(headers, ["покупна цена", "цена", "price"]);

      const supabase = createClient();
      const { data: products } = await supabase.from("product_catalog").select("*");
      const catalog = (products as ProductCatalogRow[]) ?? [];

      const bySku = new Map<string, { product: ProductCatalogRow; variant: ProductCatalogRow["variants"][number] }>();
      const byBarcode = new Map<string, { product: ProductCatalogRow; variant: ProductCatalogRow["variants"][number] }>();
      const byName = new Map<string, ProductCatalogRow>();
      for (const p of catalog) {
        byName.set(p.name.toLowerCase(), p);
        for (const v of p.variants) {
          if (v.sku) bySku.set(v.sku.toLowerCase(), { product: p, variant: v });
          if (v.barcode) byBarcode.set(v.barcode.toLowerCase(), { product: p, variant: v });
        }
      }

      const matchedRows: MatchedRow[] = raw.map((r) => {
        const name = normalize(r[nameCol ?? ""]);
        const sku = normalize(r[skuCol ?? ""]);
        const barcode = normalize(r[barcodeCol ?? ""]);
        const size = normalize(r[sizeCol ?? ""]) || null;
        const quantity = Number(normalize(r[qtyCol ?? ""])) || 1;
        const priceRaw = normalize(r[priceCol ?? ""]);
        const unitPrice = priceRaw ? Number(priceRaw.replace(",", ".")) : null;

        let match = sku ? bySku.get(sku.toLowerCase()) : undefined;
        if (!match && barcode) match = byBarcode.get(barcode.toLowerCase());
        if (!match && name) {
          const product = byName.get(name.toLowerCase());
          if (product) {
            const variant = size
              ? product.variants.find((v) => v.size?.toLowerCase() === size.toLowerCase())
              : product.variants[0];
            if (variant) match = { product, variant };
          }
        }

        return {
          productName: name || sku || barcode || "—",
          size,
          quantity,
          unitPrice,
          matched: match ?? null,
        };
      });

      setRows(matchedRows);
    } catch {
      toast.error("Грешка при четене на файла.");
    } finally {
      setIsParsing(false);
    }
  }

  function commit() {
    if (!rows) return;
    const matched = rows.filter((r) => r.matched);
    if (matched.length === 0) {
      toast.error("Няма разпознати продукти за импортиране.");
      return;
    }
    if (!warehouseId) {
      toast.error("Изберете склад за импорта.");
      return;
    }
    startTransition(async () => {
      const result = await addImportedItems(
        versionId,
        requestId,
        matched.map((r) => ({
          product: r.matched!.product,
          variant: r.matched!.variant,
          warehouseId,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
        }))
      );
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success(`Добавени ${matched.length} реда в заявката.`);
        setRows(null);
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setRows(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Импорт на редове от файл</DialogTitle>
        </DialogHeader>

        {!rows && (
          <div className="flex flex-col items-center gap-3 py-8">
            <Upload className="size-8 text-muted-foreground" />
            <label className="cursor-pointer">
              <span className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                {isParsing ? "Обработка..." : "Избери файл (.csv, .xlsx)"}
              </span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                disabled={isParsing}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
              />
            </label>
          </div>
        )}

        {rows && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Разпознати {rows.filter((r) => r.matched).length} от {rows.length} реда.
            </p>
            <div className="space-y-2">
              <Label>Склад (за целия импорт)</Label>
              <Select value={warehouseId} onValueChange={setWarehouseId}>
                <SelectTrigger>
                  <SelectValue placeholder="Избери склад..." />
                </SelectTrigger>
                <SelectContent>
                  {warehouses.map((wh) => (
                    <SelectItem key={wh.id} value={wh.id}>
                      {wh.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="max-h-80 space-y-1 overflow-y-auto">
              {rows.map((r, i) => (
                <div key={i} className="flex items-center justify-between rounded-md border p-2 text-sm">
                  <span>
                    {r.productName}
                    {r.size ? ` (${normalizeSizeLabel(r.size)})` : ""} × {r.quantity}
                  </span>
                  {r.matched ? (
                    <Badge variant="secondary">Разпознат</Badge>
                  ) : (
                    <Badge variant="destructive">Не е намерен</Badge>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отказ
          </Button>
          {rows && (
            <Button onClick={commit} disabled={isPending}>
              {isPending ? "Импортиране..." : "Импортирай"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
