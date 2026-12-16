"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ImagePicker } from "./image-picker";
import { BrandCombobox } from "./brand-combobox";
import { TagsCombobox } from "./tags-combobox";
import { PriceHistoryChart } from "./price-history-chart";
import {
  addVariant,
  deleteImage,
  deleteVariant,
  getPriceHistory,
  setPrimaryImage,
  updateProduct,
  updateVariant,
} from "./actions";
import { createClient } from "@/lib/supabase/client";
import { productImagePublicUrl } from "@/lib/storage";
import { formatEur } from "@/lib/format";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { matchedCategories } from "@/lib/categories";
import { cn } from "@/lib/utils";
import type { Category, ProductCatalogRow, ProductImage, ProductPriceHistoryRow } from "@/lib/supabase/types";

const BARCODE_MAX_LENGTH = 20;

type VariantField = "size" | "sku" | "barcode";
type VariantRow = { id: string; size: string; sku: string; barcode: string };
type UndoEntry =
  | { type: "field"; variantId: string; field: VariantField; previousValue: string }
  | { type: "delete"; variant: VariantRow };

export function ProductEditDialog({
  open,
  onOpenChange,
  product,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductCatalogRow | null;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [purchasePrice, setPurchasePrice] = useState("");
  const [salePriceEur, setSalePriceEur] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [note, setNote] = useState("");
  const [images, setImages] = useState<ProductImage[]>([]);
  const [newImages, setNewImages] = useState<File[]>([]);
  const [priceHistory, setPriceHistory] = useState<ProductPriceHistoryRow[]>([]);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const committedRef = useRef<Map<string, string>>(new Map());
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

  useEffect(() => {
    if (!product) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form when a different product is opened
    setName(product.name);
    setBrand(product.brand ?? "");
    setTags(product.tags);
    setPurchasePrice(product.purchase_price != null ? String(product.purchase_price) : "");
    setSalePriceEur(product.sale_price_eur != null ? String(product.sale_price_eur) : "");
    setNote(product.note ?? "");
    setNewImages([]);
    const loadedVariants = sortBySize(product.variants, (v) => v.size).map((v) => ({
      id: v.id,
      size: v.size ?? "",
      sku: v.sku ?? "",
      barcode: v.barcode ?? "",
    }));
    setVariants(loadedVariants);
    committedRef.current = new Map(
      loadedVariants.flatMap((v) => [
        [`${v.id}:size`, v.size],
        [`${v.id}:sku`, v.sku],
        [`${v.id}:barcode`, v.barcode],
      ])
    );
    setUndoStack([]);

    const supabase = createClient();
    supabase
      .from("product_images")
      .select("*")
      .eq("product_id", product.product_id)
      .order("sort_order", { ascending: true })
      .then(({ data }) => setImages((data as ProductImage[]) ?? []));

    getPriceHistory(product.product_id).then((data) => setPriceHistory(data as ProductPriceHistoryRow[]));
  }, [product]);

  function undo() {
    if (undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));

    if (entry.type === "field") {
      committedRef.current.set(`${entry.variantId}:${entry.field}`, entry.previousValue);
      setVariants((vs) =>
        vs.map((v) => (v.id === entry.variantId ? { ...v, [entry.field]: entry.previousValue } : v))
      );
      const variant = variants.find((v) => v.id === entry.variantId);
      const reverted = variant ? { ...variant, [entry.field]: entry.previousValue } : null;
      if (reverted) {
        startTransition(async () => {
          const result = await updateVariant(entry.variantId, {
            size: reverted.size || null,
            sku: reverted.sku || null,
            barcode: reverted.barcode || null,
          });
          if (result.error) toast.error(result.error);
          else onSaved();
        });
      }
      toast.success("Промяната е отменена.");
    } else {
      startTransition(async () => {
        const result = await addVariant(product!.product_id, {
          size: entry.variant.size || null,
          sku: entry.variant.sku || null,
          barcode: entry.variant.barcode || null,
        });
        if (result.error) {
          toast.error(result.error);
        } else if (result.id) {
          const newId = result.id;
          setVariants((vs) => [...vs, { ...entry.variant, id: newId }]);
          committedRef.current.set(`${newId}:size`, entry.variant.size);
          committedRef.current.set(`${newId}:sku`, entry.variant.sku);
          committedRef.current.set(`${newId}:barcode`, entry.variant.barcode);
          toast.success("Изтриването е отменено.");
          onSaved();
        }
      });
    }
  }

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-subscribe whenever there's something new to undo
  }, [open, undoStack, variants]);

  if (!product) return null;

  function saveDetails() {
    const formData = new FormData();
    formData.set("name", name);
    formData.set("brand", brand);
    formData.set("tags", tags.join(", "));
    formData.set("purchase_price", purchasePrice);
    formData.set("sale_price_eur", salePriceEur);
    formData.set("note", note);
    newImages.forEach((f) => formData.append("images", f));

    startTransition(async () => {
      const result = await updateProduct(product!.product_id, formData);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Продуктът е обновен.");
        setNewImages([]);
        onSaved();
        const supabase = createClient();
        const { data } = await supabase
          .from("product_images")
          .select("*")
          .eq("product_id", product!.product_id)
          .order("sort_order", { ascending: true });
        setImages((data as ProductImage[]) ?? []);
        getPriceHistory(product!.product_id).then((d) => setPriceHistory(d as ProductPriceHistoryRow[]));
      }
    });
  }

  function addVariantRow() {
    setVariants((v) => [...v, { id: `new-${Date.now()}`, size: "", sku: "", barcode: "" }]);
  }

  function updateVariantField(id: string, patch: Partial<VariantRow>) {
    setVariants((vs) => vs.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  }

  function saveVariant(
    id: string,
    { silent = false, overrides }: { silent?: boolean; overrides?: Partial<VariantRow> } = {}
  ) {
    const variant = variants.find((v) => v.id === id);
    if (!variant) return;
    const merged = { ...variant, ...overrides };
    const payload = {
      size: merged.size || null,
      sku: merged.sku || null,
      barcode: merged.barcode || null,
    };
    startTransition(async () => {
      const result = id.startsWith("new-")
        ? await addVariant(product!.product_id, payload)
        : await updateVariant(id, payload);
      if (result.error) {
        toast.error(result.error);
      } else {
        if (!silent) toast.success("Вариантът е запазен.");
        if (id.startsWith("new-") && result.id) {
          const newId = result.id;
          setVariants((vs) => vs.map((v) => (v.id === id ? { ...v, id: newId } : v)));
          for (const field of ["size", "sku", "barcode"] as const) {
            const key = `${id}:${field}`;
            if (committedRef.current.has(key)) {
              committedRef.current.set(`${newId}:${field}`, committedRef.current.get(key)!);
              committedRef.current.delete(key);
            }
          }
          setUndoStack((stack) =>
            stack.map((e) =>
              e.type === "field" && e.variantId === id ? { ...e, variantId: newId } : e
            )
          );
        }
        onSaved();
      }
    });
  }

  /** Auto-save on blur: only commits (and records an undo step) if the field
   * actually changed since it was last saved. */
  function commitVariantField(id: string, field: VariantField) {
    const current = variants.find((v) => v.id === id);
    if (!current) return;

    // Sizes drift in spelling ("2XL" vs "XXL") depending on how they were
    // entered -- canonicalize on save so the stored value matches what's
    // shown everywhere else, instead of only fixing it at display time.
    const nextValue = field === "size" ? normalizeSizeLabel(current[field]) : current[field];
    if (nextValue !== current[field]) {
      setVariants((vs) => vs.map((v) => (v.id === id ? { ...v, [field]: nextValue } : v)));
    }

    const key = `${id}:${field}`;
    const previousValue = committedRef.current.get(key) ?? current[field];
    if (nextValue === previousValue) return;

    committedRef.current.set(key, nextValue);
    setUndoStack((stack) => [...stack.slice(-19), { type: "field", variantId: id, field, previousValue }]);
    saveVariant(id, { silent: true, overrides: { [field]: nextValue } });
  }

  function removeVariant(id: string) {
    if (id.startsWith("new-")) {
      setVariants((vs) => vs.filter((v) => v.id !== id));
      return;
    }
    const variant = variants.find((v) => v.id === id);
    if (variant) {
      setUndoStack((stack) => [...stack.slice(-19), { type: "delete", variant }]);
    }
    startTransition(async () => {
      const result = await deleteVariant(id);
      if (result.error) {
        toast.error(result.error);
      } else {
        setVariants((vs) => vs.filter((v) => v.id !== id));
        onSaved();
      }
    });
  }

  function removeImage(imageId: string) {
    startTransition(async () => {
      const result = await deleteImage(imageId);
      if (result.error) {
        toast.error(result.error);
      } else {
        setImages((imgs) => imgs.filter((i) => i.id !== imageId));
        onSaved();
      }
    });
  }

  function makePrimary(imageId: string) {
    startTransition(async () => {
      await setPrimaryImage(imageId, product!.product_id);
      setImages((imgs) => imgs.map((i) => ({ ...i, is_primary: i.id === imageId })));
      onSaved();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto sm:max-w-3xl lg:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Редакция: {product.name}</DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="details">
          <TabsList>
            <TabsTrigger value="details">Детайли</TabsTrigger>
            <TabsTrigger value="variants">Варианти ({variants.length})</TabsTrigger>
            <TabsTrigger value="images">Снимки ({images.length})</TabsTrigger>
            <TabsTrigger value="price">История на цената</TabsTrigger>
          </TabsList>

          <TabsContent value="details" className="space-y-4">
            <div className="space-y-2">
              <Label>Име на продукта</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label>Brand</Label>
                <BrandCombobox value={brand} onChange={setBrand} />
              </div>
              <div className="space-y-2">
                <Label>Покупна цена</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Продажна цена (€)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={salePriceEur}
                  onChange={(e) => setSalePriceEur(e.target.value)}
                />
                {recommendedMinPrice != null && (
                  <p className="text-xs text-muted-foreground">
                    Препоръчителна мин.: {formatEur(recommendedMinPrice)}
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Тагове (категории)</Label>
              <TagsCombobox value={tags} onChange={setTags} />
            </div>
            <div className="space-y-2">
              <Label>Бележка</Label>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <Button onClick={saveDetails} disabled={isPending}>
              Запази детайлите
            </Button>
          </TabsContent>

          <TabsContent value="variants" className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Запазва се автоматично при напускане на полето · Ctrl/Cmd+Z за отмяна
            </p>
            {variants.map((v) => (
              <div key={v.id} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 rounded-md border p-2">
                <div className="space-y-1">
                  <Label className="text-xs">Размер</Label>
                  <Input
                    value={v.size}
                    onChange={(e) => updateVariantField(v.id, { size: e.target.value })}
                    onBlur={() => commitVariantField(v.id, "size")}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">SKU</Label>
                  <Input
                    value={v.sku}
                    onChange={(e) => updateVariantField(v.id, { sku: e.target.value })}
                    onBlur={() => commitVariantField(v.id, "sku")}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Barcode</Label>
                  <Input
                    value={v.barcode}
                    onChange={(e) => updateVariantField(v.id, { barcode: e.target.value })}
                    onBlur={() => commitVariantField(v.id, "barcode")}
                    className={cn(
                      v.barcode.length > BARCODE_MAX_LENGTH &&
                        "border-destructive text-destructive focus-visible:ring-destructive"
                    )}
                  />
                </div>
                <Button size="icon" variant="ghost" onClick={() => removeVariant(v.id)}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))}
            <Button variant="outline" onClick={addVariantRow}>
              + Нов размер / вариант
            </Button>
          </TabsContent>

          <TabsContent value="images" className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {images.map((img) => (
                <div key={img.id} className="relative size-24 overflow-hidden rounded-md border">
                  {/* eslint-disable-next-line @next/next/no-img-element -- storage thumbnail, next/image optimizer can't reach 127.0.0.1 */}
                  <img
                    src={productImagePublicUrl(img.storage_path) ?? undefined}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                  {img.is_primary && (
                    <Badge className="absolute left-1 top-1 h-5 px-1 text-[10px]">Основна</Badge>
                  )}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 px-1 py-0.5">
                    <button onClick={() => makePrimary(img.id)} title="Направи основна">
                      <Star className="size-3.5 text-white" />
                    </button>
                    <button onClick={() => removeImage(img.id)} title="Изтрий">
                      <Trash2 className="size-3.5 text-white" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <ImagePicker files={newImages} onChange={setNewImages} />
            {newImages.length > 0 && (
              <Button size="sm" onClick={saveDetails} disabled={isPending}>
                Качи нови снимки
              </Button>
            )}
          </TabsContent>

          <TabsContent value="price" className="space-y-3">
            <PriceHistoryChart history={priceHistory} />
            {priceHistory.length > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                {[...priceHistory].reverse().map((h) => (
                  <div key={h.id} className="flex justify-between border-b py-1">
                    <span>{new Date(h.created_at).toLocaleString("bg-BG")}</span>
                    <span className="font-medium text-foreground">{h.purchase_price.toFixed(2)} $</span>
                    <span>{h.source === "request_item" ? "от заявка" : "ръчно"}</span>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Затвори
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
