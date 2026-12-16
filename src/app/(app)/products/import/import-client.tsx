"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/client";
import {
  computePreviewStats,
  detectColumns,
  parseRowsIntoGroups,
  type ExistingCatalogEntry,
  type ImportPreviewStats,
  type ParsedProductGroup,
  type RecognizedColumns,
} from "./parse";
import { commitShopifyImport } from "./actions";

type Row = Record<string, string>;

const COLUMN_LABELS: Record<keyof RecognizedColumns, string> = {
  title: "Product title",
  sku: "Variant SKU",
  barcode: "Variant barcode",
  size: "Variant option (размер)",
  vendor: "Vendor / Brand",
  tags: "Tags (→ категории)",
  imageSrc: "Image Src",
  purchasePrice: "Purchase price",
};

export function ImportClient() {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [columns, setColumns] = useState<RecognizedColumns | null>(null);
  const [groups, setGroups] = useState<ParsedProductGroup[] | null>(null);
  const [stats, setStats] = useState<ImportPreviewStats | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isCommitting, startCommit] = useTransition();
  const [result, setResult] = useState<{
    created: number;
    skipped: number;
    imagesFailed: number;
    skippedDetails: { name: string; reason: string }[];
  } | null>(null);

  async function handleFile(file: File) {
    setIsParsing(true);
    setResult(null);
    try {
      let rows: Row[] = [];

      if (file.name.toLowerCase().endsWith(".csv")) {
        const Papa = (await import("papaparse")).default;
        const text = await file.text();
        const parsed = Papa.parse<Row>(text, { header: true, skipEmptyLines: true });
        rows = parsed.data;
      } else {
        const XLSX = await import("xlsx");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json<Row>(sheet, { defval: "" });
      }

      if (rows.length === 0) {
        toast.error("Файлът е празен или няма разпознаваеми редове.");
        return;
      }

      const headers = Object.keys(rows[0]);
      const detected = detectColumns(headers);
      const parsedGroups = parseRowsIntoGroups(rows, detected);

      const supabase = createClient();
      const { data: existingProducts } = await supabase.from("product_catalog").select("name, variants");
      const existing: ExistingCatalogEntry[] = (existingProducts ?? []).flatMap((p) => {
        const variants = (p.variants as { sku: string | null; barcode: string | null }[]) ?? [];
        if (variants.length === 0) return [{ sku: null, barcode: null, name: p.name }];
        return variants.map((v) => ({ sku: v.sku, barcode: v.barcode, name: p.name }));
      });

      setColumns(detected);
      setGroups(parsedGroups);
      setStats(computePreviewStats(parsedGroups, existing));
      setFileName(file.name);
    } catch {
      toast.error("Грешка при четене на файла.");
    } finally {
      setIsParsing(false);
    }
  }

  function commit() {
    if (!groups) return;
    const toImport = groups; // duplicate re-check happens server-side too
    startCommit(async () => {
      const res = await commitShopifyImport(toImport);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setResult(res);
      toast.success(`Импортирани ${res.created} продукта.`);
    });
  }

  function reset() {
    setFileName(null);
    setColumns(null);
    setGroups(null);
    setStats(null);
    setResult(null);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Импорт от Shopify</h1>
        <p className="text-sm text-muted-foreground">
          Качете CSV или Excel файл, експортиран от Shopify (Products export).
        </p>
      </div>

      {!groups && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10">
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
          </CardContent>
        </Card>
      )}

      {groups && stats && columns && !result && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Преглед: {fileName}</CardTitle>
              <CardDescription>Провери статистиките преди финалния импорт.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Ще бъдат добавени" value={stats.toCreate} />
                <Stat label="Вече съществуват" value={stats.existing} />
                <Stat label="Без снимка" value={stats.withoutImage} warn={stats.withoutImage > 0} />
                <Stat
                  label="Липсва SKU/Barcode"
                  value={stats.rowsMissingSkuBarcode}
                  warn={stats.rowsMissingSkuBarcode > 0}
                />
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Разпознати колони</p>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(COLUMN_LABELS) as (keyof RecognizedColumns)[]).map((key) => (
                    <Badge key={key} variant={columns[key] ? "secondary" : "outline"}>
                      {columns[key] ? (
                        <CheckCircle2 className="size-3" />
                      ) : null}
                      {COLUMN_LABELS[key]}
                      {columns[key] ? `: ${columns[key]}` : " — не е намерена"}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={reset} disabled={isCommitting}>
              Отказ
            </Button>
            <Button onClick={commit} disabled={isCommitting || stats.toCreate === 0}>
              {isCommitting ? "Импортиране... (изтеглят се снимки, не затваряй страницата)" : `Импортирай ${stats.toCreate} продукта`}
            </Button>
          </div>
        </>
      )}

      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Импортът завърши</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Добавени" value={result.created} />
              <Stat label="Пропуснати (дублирани)" value={result.skipped} />
              <Stat label="Неуспешни снимки" value={result.imagesFailed} warn={result.imagesFailed > 0} />
            </div>
            {result.skippedDetails.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium">Пропуснати продукти</p>
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border">
                  {result.skippedDetails.map((s, i) => (
                    <div key={i} className="flex items-start justify-between gap-3 border-b px-3 py-2 text-sm last:border-0">
                      <span className="font-medium">{s.name}</span>
                      <span className="text-right text-muted-foreground">{s.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset}>
                Нов импорт
              </Button>
              <Button onClick={() => router.push("/products")}>Към продуктите</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-semibold ${warn ? "text-amber-600 dark:text-amber-500" : ""}`}>{value}</p>
    </div>
  );
}
