"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ImageOff, Plus, Search } from "lucide-react";
import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/client";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { productImagePublicUrl } from "@/lib/storage";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { searchTokens } from "@/lib/search";
import { ProductCreateDialog } from "@/app/(app)/products/product-create-dialog";
import { addItemsToVersion } from "../actions";
import type { ProductCatalogRow, VariantSummary, Warehouse } from "@/lib/supabase/types";

/** quantities[variantId][warehouseId] = qty string. A variant is included in
 * the request as soon as any of its warehouse quantities is > 0 -- there's
 * no separate checkbox, so nothing can be "checked but zero" or vice versa. */
type Quantities = Record<string, Record<string, string>>;

function parseQty(raw: string | undefined): number {
  return Math.max(0, parseInt(raw ?? "", 10) || 0);
}

export function AddProductDialog({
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
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search, 250);
  const [results, setResults] = useState<ProductCatalogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [quantities, setQuantities] = useState<Quantities>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [bulkQtyDrafts, setBulkQtyDrafts] = useState<Record<string, string>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function refreshResults() {
    const supabase = createClient();
    let query = supabase
      .from("product_catalog")
      .select("*")
      .gt("image_count", 0)
      .order("created_at", { ascending: false })
      .limit(50);
    for (const token of searchTokens(debounced)) {
      query = query.ilike("search_text", `%${token}%`);
    }
    return query.then(({ data, error }) => {
      if (!error) setResults((data as ProductCatalogRow[]) ?? []);
    });
  }

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kick off the search load when the dialog opens
    setLoading(true);
    refreshResults().then(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, open]);

  useEffect(() => {
    if (!open || warehouses.length > 0) return;
    const supabase = createClient();
    supabase
      .from("warehouses")
      .select("*")
      .order("sort_order")
      .then(({ data }) => setWarehouses((data as Warehouse[]) ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function setVariantQty(variantId: string, warehouseId: string, value: string) {
    setQuantities((q) => ({
      ...q,
      [variantId]: { ...q[variantId], [warehouseId]: value },
    }));
  }

  function toggleExpand(product: ProductCatalogRow) {
    setExpanded((cur) => (cur === product.product_id ? null : product.product_id));
    setBulkQtyDrafts({});
    if (priceDrafts[product.product_id] === undefined) {
      setPriceDrafts((d) => ({
        ...d,
        [product.product_id]: product.purchase_price != null ? String(product.purchase_price) : "",
      }));
    }
  }

  function applyBulkQty(variants: VariantSummary[], warehouseId: string, value: string) {
    const n = Math.max(0, parseInt(value, 10) || 0);
    setBulkQtyDrafts((d) => ({ ...d, [warehouseId]: String(n) }));
    setQuantities((q) => {
      const next = { ...q };
      for (const v of variants) {
        next[v.id] = { ...next[v.id], [warehouseId]: String(n) };
      }
      return next;
    });
  }

  function addProduct(product: ProductCatalogRow, isNew = false) {
    const selections: { variant: VariantSummary; warehouseId: string; quantity: number }[] = [];
    for (const v of product.variants) {
      for (const wh of warehouses) {
        const qty = parseQty(quantities[v.id]?.[wh.id]);
        if (qty > 0) selections.push({ variant: v, warehouseId: wh.id, quantity: qty });
      }
    }
    if (selections.length === 0) {
      toast.error("Въведете бройка за поне един склад.");
      return;
    }
    const priceRaw = priceDrafts[product.product_id];
    const priceOverride = priceRaw !== undefined && priceRaw !== "" ? Number(priceRaw) : null;

    startTransition(async () => {
      const result = await addItemsToVersion(versionId, requestId, product, selections, isNew, priceOverride);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success(`${product.name} е добавен в заявката.`);
        setExpanded(null);
      }
    });
  }

  async function handleProductCreated(
    newProduct: { product_id: string },
    quantitiesBySize?: Record<string, number>
  ) {
    const supabase = createClient();
    const { data } = await supabase
      .from("product_catalog")
      .select("*")
      .eq("product_id", newProduct.product_id)
      .single();
    if (data && warehouses.length > 0) {
      const product = data as ProductCatalogRow;
      // The inline "Създай продукт" flow only collects one quantity per
      // size (no per-warehouse split there) -- put it all on the first
      // configured warehouse rather than guessing a split.
      const primaryWarehouse = warehouses[0];
      startTransition(async () => {
        const result = await addItemsToVersion(
          versionId,
          requestId,
          product,
          product.variants.map((v) => ({
            variant: v,
            warehouseId: primaryWarehouse.id,
            quantity: quantitiesBySize?.[v.size ?? ""] ?? 1,
          })),
          true
        );
        if (result.error) {
          toast.error(result.error);
        } else {
          toast.success(`${product.name} е създаден и добавен в заявката (${primaryWarehouse.name}).`);
        }
      });
    }
    refreshResults();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-hidden p-0">
        <DialogHeader className="border-b p-4 pb-3">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle>Добави продукт</DialogTitle>
            <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus className="size-3.5" />
              Създай продукт
            </Button>
          </div>
          <div className="relative mt-2">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Търси по име, SKU, barcode..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {loading && <p className="p-4 text-center text-sm text-muted-foreground">Търсене...</p>}
          {!loading && results.length === 0 && (
            <p className="p-4 text-center text-sm text-muted-foreground">Няма намерени продукти.</p>
          )}
          {results.map((product) => {
            const imageUrl = productImagePublicUrl(product.primary_image_path);
            const isExpanded = expanded === product.product_id;
            const variants = sortBySize(product.variants, (v) => v.size);
            return (
              <div key={product.product_id} className="border-b last:border-0">
                <button
                  type="button"
                  onClick={() => toggleExpand(product)}
                  className="flex w-full items-center gap-3 p-2 text-left hover:bg-accent"
                >
                  <div className="relative size-12 shrink-0 overflow-hidden rounded-md bg-muted">
                    {imageUrl ? (
                      <Image src={imageUrl} alt={product.name} fill sizes="48px" className="object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <ImageOff className="size-4 text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{product.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{product.brand}</p>
                  </div>
                  {variants.length > 1 && (
                    <Badge variant="outline" className="shrink-0">
                      {variants.length} вар.
                    </Badge>
                  )}
                </button>

                {isExpanded && (
                  <div className="space-y-2 bg-muted/30 p-3">
                    <div className="flex items-center gap-2">
                      <Label className="w-16 shrink-0 text-xs">Цена</Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        className="w-28"
                        value={priceDrafts[product.product_id] ?? ""}
                        onChange={(e) =>
                          setPriceDrafts((d) => ({ ...d, [product.product_id]: e.target.value }))
                        }
                      />
                      <span className="text-xs text-muted-foreground">
                        Ще обнови цената на продукта навсякъде.
                      </span>
                    </div>

                    {warehouses.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Няма настроени складове. Добавете поне един от Настройки.
                      </p>
                    ) : (
                      <>
                        {variants.length > 1 && (
                          <div
                            className="grid items-center gap-2 border-b pb-2 text-xs text-muted-foreground"
                            style={{ gridTemplateColumns: `1fr 1fr repeat(${warehouses.length}, 5rem)` }}
                          >
                            <span />
                            <span>Приложи за всички:</span>
                            {warehouses.map((wh) => (
                              <Input
                                key={wh.id}
                                type="number"
                                min={0}
                                placeholder={wh.name}
                                title={wh.name}
                                className="h-8 w-20"
                                value={bulkQtyDrafts[wh.id] ?? ""}
                                onChange={(e) =>
                                  setBulkQtyDrafts((d) => ({ ...d, [wh.id]: e.target.value }))
                                }
                                onBlur={(e) => applyBulkQty(variants, wh.id, e.target.value)}
                                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                              />
                            ))}
                          </div>
                        )}
                        {warehouses.length > 1 && (
                          <div
                            className="grid gap-2 text-[11px] font-medium text-muted-foreground"
                            style={{ gridTemplateColumns: `1fr 1fr repeat(${warehouses.length}, 5rem)` }}
                          >
                            <span />
                            <span />
                            {warehouses.map((wh) => (
                              <span key={wh.id} className="text-center">
                                {wh.name}
                              </span>
                            ))}
                          </div>
                        )}
                        {variants.map((v) => (
                          <div
                            key={v.id}
                            className="grid items-center gap-2 text-sm"
                            style={{ gridTemplateColumns: `1fr 1fr repeat(${warehouses.length}, 5rem)` }}
                          >
                            <span className="truncate">{normalizeSizeLabel(v.size) || "—"}</span>
                            <span className="truncate text-xs text-muted-foreground">
                              {v.sku ?? v.barcode ?? ""}
                            </span>
                            {warehouses.map((wh) => (
                              <Input
                                key={wh.id}
                                type="number"
                                min={0}
                                placeholder="0"
                                title={warehouses.length === 1 ? wh.name : undefined}
                                className="h-8 w-20"
                                value={quantities[v.id]?.[wh.id] ?? ""}
                                onChange={(e) => setVariantQty(v.id, wh.id, e.target.value)}
                              />
                            ))}
                          </div>
                        ))}
                      </>
                    )}
                    <Button size="sm" onClick={() => addProduct(product)} disabled={isPending}>
                      Добави в заявката
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>

      <ProductCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {}}
        onCreatedProduct={handleProductCreated}
        showQuantities
      />
    </Dialog>
  );
}
