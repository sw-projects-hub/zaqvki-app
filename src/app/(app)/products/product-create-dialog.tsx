"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImagePicker } from "./image-picker";
import { BrandCombobox } from "./brand-combobox";
import { TagsCombobox } from "./tags-combobox";
import { createProduct } from "./actions";
import { createClient } from "@/lib/supabase/client";
import { formatEur } from "@/lib/format";
import { matchedCategories } from "@/lib/categories";
import { cn } from "@/lib/utils";
import { normalizeSizeLabel } from "@/lib/sizes";
import type { Category } from "@/lib/supabase/types";

const BARCODE_MAX_LENGTH = 20;

const emptyFieldState = {
  name: "",
  brand: "",
  note: "",
  sku: "",
  barcode: "",
  purchasePrice: "",
  salePriceEur: "",
};

interface VariantRow {
  value: string;
  sku: string;
  barcode: string;
  qty: string;
  multiplier: string;
}

const VARIANT_PRESETS: { label: string; values: string[] }[] = [
  { label: "S–XXL", values: ["S", "M", "L", "XL", "XXL"] },
  { label: "XS–XL", values: ["XS", "S", "M", "L", "XL"] },
  { label: "XS–XXL", values: ["XS", "S", "M", "L", "XL", "XXL"] },
  { label: "S–3XL", values: ["S", "M", "L", "XL", "XXL", "XXXL"] },
  { label: "36–45", values: ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45"] },
];

function findDuplicateIdentifier(rows: { value: string; sku: string; barcode: string }[]): string | null {
  const skus = new Map<string, string>();
  const barcodes = new Map<string, string>();
  for (const r of rows) {
    const sku = r.sku.trim().toLowerCase();
    const barcode = r.barcode.trim().toLowerCase();
    if (sku) {
      if (skus.has(sku)) return `SKU „${r.sku.trim()}“ е въведен за повече от една разновидност.`;
      skus.set(sku, r.value);
    }
    if (barcode) {
      if (barcodes.has(barcode)) return `Barcode „${r.barcode.trim()}“ е въведен за повече от една разновидност.`;
      barcodes.set(barcode, r.value);
    }
  }
  return null;
}

export function ProductCreateDialog({
  open,
  onOpenChange,
  onCreated,
  onCreatedProduct,
  showQuantities = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  onCreatedProduct?: (product: { product_id: string }, quantities?: Record<string, number>) => void;
  showQuantities?: boolean;
}) {
  const [fields, setFields] = useState(emptyFieldState);
  const [tags, setTags] = useState<string[]>([]);
  const [images, setImages] = useState<File[]>([]);
  const [hasVariants, setHasVariants] = useState(false);
  const [variantName, setVariantName] = useState("Размер");
  const [variantValue, setVariantValue] = useState("");
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);
  const [masterSku, setMasterSku] = useState("");
  const [masterBarcode, setMasterBarcode] = useState("");
  const [singleQty, setSingleQty] = useState("1");
  const [seriesCount, setSeriesCount] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("categories")
      .select("*")
      .then(({ data }) => setCategories((data as Category[]) ?? []));
  }, []);

  // Highest recommended minimum across every category this product's tags
  // match -- safer to never undercut than to pick an arbitrary one of them.
  const recommendedMinPrice = useMemo(() => {
    const prices = matchedCategories(tags, categories)
      .map((c) => c.min_sale_price_eur)
      .filter((p): p is number => p != null);
    return prices.length > 0 ? Math.max(...prices) : null;
  }, [tags, categories]);

  function reset() {
    setFields(emptyFieldState);
    setTags([]);
    setImages([]);
    setHasVariants(false);
    setVariantName("Размер");
    setVariantValue("");
    setVariantRows([]);
    setMasterSku("");
    setMasterBarcode("");
    setSingleQty("1");
    setSeriesCount("");
  }

  /** Recompute a row's quantity from its multiplier x the series count, if a series count is set. */
  function seriesQty(multiplier: string): string | null {
    const n = parseInt(seriesCount, 10);
    if (!Number.isFinite(n) || n <= 0) return null;
    return String(Math.max(1, Math.round((parseFloat(multiplier) || 1) * n)));
  }

  function applySeriesCount(raw: string) {
    setSeriesCount(raw);
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 0) return;
    setVariantRows((rs) =>
      rs.map((r) => ({ ...r, qty: String(Math.max(1, Math.round((parseFloat(r.multiplier) || 1) * n))) }))
    );
  }

  function applyMasterSku(value: string) {
    setMasterSku(value);
    const v = value.trim();
    if (!v) return;
    setVariantRows((rs) => rs.map((r) => ({ ...r, sku: `${v}-${r.value}` })));
  }

  function applyMasterBarcode(value: string) {
    setMasterBarcode(value);
    const v = value.trim();
    if (!v) return;
    setVariantRows((rs) => rs.map((r) => ({ ...r, barcode: `${v}-${r.value}` })));
  }

  function addVariantValue() {
    const v = normalizeSizeLabel(variantValue);
    if (!v || variantRows.some((r) => r.value.toLowerCase() === v.toLowerCase())) {
      setVariantValue("");
      return;
    }
    const sku = masterSku.trim() ? `${masterSku.trim()}-${v}` : "";
    const barcode = masterBarcode.trim() ? `${masterBarcode.trim()}-${v}` : "";
    const qty = seriesQty("1") ?? "1";
    setVariantRows((rs) => [...rs, { value: v, sku, barcode, qty, multiplier: "1" }]);
    setVariantValue("");
  }

  function addPreset(values: string[]) {
    const sMasterSku = masterSku.trim();
    const sMasterBarcode = masterBarcode.trim();
    setVariantRows((rs) => {
      const existing = new Set(rs.map((r) => r.value.toLowerCase()));
      const additions = values
        .filter((v) => !existing.has(v.toLowerCase()))
        .map((v) => ({
          value: v,
          sku: sMasterSku ? `${sMasterSku}-${v}` : "",
          barcode: sMasterBarcode ? `${sMasterBarcode}-${v}` : "",
          qty: seriesQty("1") ?? "1",
          multiplier: "1",
        }));
      return [...rs, ...additions];
    });
  }

  function updateVariantRow(index: number, patch: Partial<VariantRow>) {
    setVariantRows((rs) =>
      rs.map((r, i) => {
        if (i !== index) return r;
        const next = { ...r, ...patch };
        if (patch.multiplier !== undefined) {
          next.qty = seriesQty(next.multiplier) ?? next.qty;
        }
        return next;
      })
    );
  }

  function removeVariantRow(index: number) {
    setVariantRows((rs) => rs.filter((_, i) => i !== index));
  }

  function submit() {
    if (!fields.name.trim()) {
      toast.error("Името е задължително.");
      return;
    }
    if (hasVariants && variantRows.length === 0) {
      toast.error("Добавете поне една разновидност.");
      return;
    }
    if (hasVariants) {
      const dupError = findDuplicateIdentifier(variantRows);
      if (dupError) {
        toast.error(dupError);
        return;
      }
    }

    const variants = hasVariants
      ? variantRows.map((r) => ({ size: r.value, sku: r.sku.trim() || null, barcode: r.barcode.trim() || null }))
      : [{ size: null, sku: fields.sku || null, barcode: fields.barcode || null }];

    const formData = new FormData();
    formData.set("name", fields.name);
    formData.set("brand", fields.brand);
    formData.set("tags", tags.join(", "));
    formData.set("note", fields.note);
    formData.set("purchase_price", fields.purchasePrice);
    formData.set("sale_price_eur", fields.salePriceEur);
    formData.set("variants_json", JSON.stringify(variants));
    images.forEach((file) => formData.append("images", file));

    const quantities: Record<string, number> = hasVariants
      ? Object.fromEntries(variantRows.map((r) => [r.value, Math.max(1, parseInt(r.qty, 10) || 1)]))
      : { "": Math.max(1, parseInt(singleQty, 10) || 1) };

    startTransition(async () => {
      const result = await createProduct(formData);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Продуктът е добавен.");
        reset();
        onOpenChange(false);
        onCreated();
        if (result.id) onCreatedProduct?.({ product_id: result.id }, quantities);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto sm:max-w-xl lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Нов продукт</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Снимка</Label>
            <ImagePicker files={images} onChange={setImages} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="p-name">Име на продукта *</Label>
            <Input
              id="p-name"
              value={fields.name}
              onChange={(e) => setFields((f) => ({ ...f, name: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label htmlFor="p-brand">Brand</Label>
              <BrandCombobox
                value={fields.brand}
                onChange={(brand) => setFields((f) => ({ ...f, brand }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-price">Покупна цена</Label>
              <Input
                id="p-price"
                type="number"
                step="0.01"
                value={fields.purchasePrice}
                onChange={(e) => setFields((f) => ({ ...f, purchasePrice: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-sale-price">Продажна цена (€)</Label>
              <Input
                id="p-sale-price"
                type="number"
                step="0.01"
                value={fields.salePriceEur}
                onChange={(e) => setFields((f) => ({ ...f, salePriceEur: e.target.value }))}
              />
              {recommendedMinPrice != null && (
                <p className="text-xs text-muted-foreground">
                  Препоръчителна мин.: {formatEur(recommendedMinPrice)}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="p-tags">Тагове (категории)</Label>
            <TagsCombobox value={tags} onChange={setTags} />
            <p className="text-xs text-muted-foreground">
              Таговете, започващи с „c_“, определят категорията автоматично.
            </p>
          </div>

          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="text-sm font-medium">Продуктът има разновидности</p>
              <p className="text-xs text-muted-foreground">напр. различни размери</p>
            </div>
            <Switch checked={hasVariants} onCheckedChange={setHasVariants} />
          </div>

          {!hasVariants && (
            <div className={cn("grid gap-3", showQuantities ? "grid-cols-3" : "grid-cols-2")}>
              <div className="space-y-2">
                <Label htmlFor="p-sku">SKU</Label>
                <Input
                  id="p-sku"
                  value={fields.sku}
                  onChange={(e) => setFields((f) => ({ ...f, sku: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="p-barcode">Barcode</Label>
                <Input
                  id="p-barcode"
                  value={fields.barcode}
                  onChange={(e) => setFields((f) => ({ ...f, barcode: e.target.value }))}
                  className={cn(
                    fields.barcode.length > BARCODE_MAX_LENGTH &&
                      "border-destructive text-destructive focus-visible:ring-destructive"
                  )}
                />
              </div>
              {showQuantities && (
                <div className="space-y-2">
                  <Label htmlFor="p-qty">Бройки</Label>
                  <Input
                    id="p-qty"
                    type="number"
                    min={1}
                    value={singleQty}
                    onChange={(e) => setSingleQty(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {hasVariants && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="space-y-2">
                <Label htmlFor="p-variant-name">Име на разновидността</Label>
                <Input
                  id="p-variant-name"
                  placeholder="напр. Размер"
                  value={variantName}
                  onChange={(e) => setVariantName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Бързо добавяне</Label>
                <div className="flex flex-wrap gap-1.5">
                  {VARIANT_PRESETS.map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addPreset(preset.values)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="p-variant-value">
                  Стойности ({variantName || "разновидност"})
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="p-variant-value"
                    placeholder="напр. XS, S, M..."
                    value={variantValue}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addVariantValue();
                      }
                    }}
                    onChange={(e) => setVariantValue(e.target.value)}
                  />
                  <Button type="button" variant="outline" onClick={addVariantValue}>
                    Добави
                  </Button>
                </div>
              </div>

              {variantRows.length > 0 ? (
                <div className="space-y-2">
                  {showQuantities && (
                    <div className="flex items-end gap-2 rounded-md border border-dashed p-2">
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs text-muted-foreground">
                          Брой серии (× множителя за всеки размер)
                        </Label>
                        <Input
                          type="number"
                          min={1}
                          placeholder="напр. 5"
                          value={seriesCount}
                          onChange={(e) => applySeriesCount(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                  <div
                    className={cn(
                      "grid items-end gap-2 rounded-md border border-dashed p-2",
                      showQuantities ? "grid-cols-[1fr_1fr_1fr_0.7fr_0.7fr_auto]" : "grid-cols-[1fr_1fr_1fr_auto]"
                    )}
                  >
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Масово попълване</Label>
                    </div>
                    <div className="space-y-1">
                      <Input
                        placeholder="напр. SKU"
                        value={masterSku}
                        onChange={(e) => applyMasterSku(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Input
                        placeholder="напр. BARCODE"
                        value={masterBarcode}
                        onChange={(e) => applyMasterBarcode(e.target.value)}
                      />
                    </div>
                    {showQuantities && (
                      <>
                        <div />
                        <div />
                      </>
                    )}
                    <div />
                  </div>
                  {variantRows.map((row, i) => (
                    <div
                      key={i}
                      className={cn(
                        "grid items-end gap-2 rounded-md border p-2",
                        showQuantities ? "grid-cols-[1fr_1fr_1fr_0.7fr_0.7fr_auto]" : "grid-cols-[1fr_1fr_1fr_auto]"
                      )}
                    >
                      <div className="space-y-1">
                        <Label className="text-xs">{variantName || "Стойност"}</Label>
                        <Input value={row.value} disabled className="font-medium" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">SKU</Label>
                        <Input
                          value={row.sku}
                          onChange={(e) => updateVariantRow(i, { sku: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Barcode</Label>
                        <Input
                          value={row.barcode}
                          onChange={(e) => updateVariantRow(i, { barcode: e.target.value })}
                          className={cn(
                            row.barcode.length > BARCODE_MAX_LENGTH &&
                              "border-destructive text-destructive focus-visible:ring-destructive"
                          )}
                        />
                      </div>
                      {showQuantities && (
                        <>
                          <div className="space-y-1">
                            <Label className="text-xs" title="Множител за серия">
                              ×серия
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              step="0.5"
                              value={row.multiplier}
                              onChange={(e) => updateVariantRow(i, { multiplier: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Бр.</Label>
                            <Input
                              type="number"
                              min={1}
                              value={row.qty}
                              onChange={(e) => updateVariantRow(i, { qty: e.target.value })}
                            />
                          </div>
                        </>
                      )}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => removeVariantRow(i)}
                      >
                        <X className="size-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Няма добавени стойности.</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="p-note">Бележка</Label>
            <Textarea
              id="p-note"
              rows={2}
              value={fields.note}
              onChange={(e) => setFields((f) => ({ ...f, note: e.target.value }))}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отказ
          </Button>
          <Button onClick={submit} disabled={isPending}>
            {isPending ? "Запазване..." : "Запази"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
