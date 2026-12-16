"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ImageOff, Search } from "lucide-react";
import Image from "next/image";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { productImagePublicUrl } from "@/lib/storage";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { searchTokens } from "@/lib/search";
import { replaceDummyItem } from "../actions";
import type { ProductCatalogRow, RequestItem } from "@/lib/supabase/types";

/** Search-and-pick UI for swapping a dummy line for a real catalog product.
 * A deliberately trimmed-down version of AddProductDialog's list: no
 * quantity grid, no per-warehouse columns -- the dummy already has a
 * warehouse/quantity/price, we're only filling in which real product and
 * which size it maps to. */
export function ReplaceDummyDialog({
  open,
  onOpenChange,
  item,
  requestId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: RequestItem | null;
  requestId: string;
}) {
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search, 250);
  const [results, setResults] = useState<ProductCatalogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kick off the search load when the dialog opens
    setLoading(true);
    const supabase = createClient();
    let query = supabase
      .from("product_catalog")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    for (const token of searchTokens(debounced)) {
      query = query.ilike("search_text", `%${token}%`);
    }
    query.then(({ data, error }) => {
      if (!error) setResults((data as ProductCatalogRow[]) ?? []);
      setLoading(false);
    });
  }, [debounced, open]);

  useEffect(() => {
    if (open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset search UI once the dialog closes
    setSearch("");
    setExpandedId(null);
  }, [open]);

  function confirmReplace(product: ProductCatalogRow, variantId: string) {
    if (!item) return;
    startTransition(async () => {
      const result = await replaceDummyItem(item.id, requestId, product, variantId);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success(`Заменено с ${product.name}.`);
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-hidden p-0">
        <DialogHeader className="border-b p-4 pb-3">
          <DialogTitle>Замени „{item?.product_name}“ с истински продукт</DialogTitle>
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
            const isExpanded = expandedId === product.product_id;
            const variants = sortBySize(product.variants, (v) => v.size);
            return (
              <div key={product.product_id} className="border-b last:border-0">
                <button
                  type="button"
                  onClick={() =>
                    variants.length <= 1
                      ? confirmReplace(product, variants[0]?.id ?? "")
                      : setExpandedId(isExpanded ? null : product.product_id)
                  }
                  disabled={isPending}
                  className="flex w-full items-center gap-3 p-2 text-left hover:bg-accent disabled:opacity-50"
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
                  <div className="flex flex-wrap gap-1.5 bg-muted/30 p-3">
                    {variants.map((v) => (
                      <Button
                        key={v.id}
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => confirmReplace(product, v.id)}
                      >
                        {normalizeSizeLabel(v.size) || "—"}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
