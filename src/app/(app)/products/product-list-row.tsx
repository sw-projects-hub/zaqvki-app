"use client";

import { useState } from "react";
import Image from "next/image";
import { ImageOff, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { productImagePublicUrl } from "@/lib/storage";
import { formatEur, formatMoney } from "@/lib/format";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { matchedCategoryNames } from "@/lib/categories";
import { CopyableCode } from "@/components/copyable-code";
import { ImageCarouselDialog } from "@/components/image-carousel-dialog";
import { createClient } from "@/lib/supabase/client";
import type { Category, ProductCatalogRow, ProductImage } from "@/lib/supabase/types";

export function ProductListRow({
  product,
  categories,
  isAdmin,
  selected,
  onToggleSelect,
  onEdit,
  onDelete,
}: {
  product: ProductCatalogRow;
  categories: Category[];
  isAdmin: boolean;
  selected: boolean;
  onToggleSelect: (checked: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const imageUrl = productImagePublicUrl(product.primary_image_path);
  const variants = sortBySize(product.variants, (v) => v.size);
  const categoryNames = matchedCategoryNames(product.tags, categories);
  const singleVariant = variants.length === 1 ? variants[0] : null;

  const [carouselOpen, setCarouselOpen] = useState(false);
  const [imagePaths, setImagePaths] = useState<string[] | null>(null);

  function openCarousel() {
    if (product.image_count === 0) return;
    setCarouselOpen(true);
    if (imagePaths) return;
    const supabase = createClient();
    supabase
      .from("product_images")
      .select("*")
      .eq("product_id", product.product_id)
      .order("sort_order", { ascending: true })
      .then(({ data }) => {
        setImagePaths(((data as ProductImage[]) ?? []).map((i) => i.storage_path));
      });
  }

  return (
    <div className="flex items-center gap-3 border-b px-3 py-2 last:border-0 hover:bg-accent/50">
      {isAdmin && (
        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={selected} onCheckedChange={(c) => onToggleSelect(!!c)} />
        </div>
      )}
      <button
        type="button"
        onClick={openCarousel}
        className="relative size-12 shrink-0 overflow-hidden rounded-md bg-muted"
        disabled={product.image_count === 0}
      >
        {imageUrl ? (
          <Image src={imageUrl} alt={product.name} fill sizes="48px" className="object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ImageOff className="size-4 text-muted-foreground" />
          </div>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{product.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[product.brand, categoryNames.join(", ")].filter(Boolean).join(" · ") || "—"}
        </p>
      </div>
      <div className="w-20 shrink-0 text-right text-sm">
        <p className="font-medium">{product.purchase_price != null ? formatMoney(product.purchase_price) : "—"}</p>
        {product.sale_price_eur != null && (
          <p className="text-xs text-muted-foreground">{formatEur(product.sale_price_eur)}</p>
        )}
      </div>
      <div className="hidden w-56 shrink-0 sm:block">
        {singleVariant ? (
          <div className="flex flex-wrap gap-1">
            {singleVariant.sku && <CopyableCode label="SKU" value={singleVariant.sku} />}
            {singleVariant.barcode && <CopyableCode label="Barcode" value={singleVariant.barcode} />}
            {!singleVariant.sku && !singleVariant.barcode && (
              <span className="text-xs text-muted-foreground">—</span>
            )}
          </div>
        ) : (
          <Badge variant="outline">{variants.length} вар.</Badge>
        )}
      </div>
      {isAdmin && (
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" onClick={onEdit}>
            <Pencil className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onDelete}>
            <Trash2 className="size-4 text-destructive" />
          </Button>
        </div>
      )}

      <ImageCarouselDialog
        open={carouselOpen}
        onOpenChange={setCarouselOpen}
        storagePaths={imagePaths ?? (product.primary_image_path ? [product.primary_image_path] : [])}
        title={product.name}
        info={
          <div className="space-y-2">
            <p className="text-sm font-medium">
              {product.purchase_price != null ? formatMoney(product.purchase_price) : "без цена"}
              {product.sale_price_eur != null && (
                <span className="ml-2 font-normal text-muted-foreground">
                  {formatEur(product.sale_price_eur)}
                </span>
              )}
            </p>
            <div className="space-y-1.5 text-sm">
              {variants.map((v) => (
                <div key={v.id} className="rounded-md border p-2">
                  {v.size && <p className="font-medium">{normalizeSizeLabel(v.size)}</p>}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {v.sku && <CopyableCode label="SKU" value={v.sku} />}
                    {v.barcode && <CopyableCode label="Barcode" value={v.barcode} />}
                    {!v.sku && !v.barcode && <span className="text-xs text-muted-foreground">—</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        }
      />
    </div>
  );
}
