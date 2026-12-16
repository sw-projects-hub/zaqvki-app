"use client";

import { useState } from "react";
import Image from "next/image";
import { ImageOff, List, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { productImagePublicUrl } from "@/lib/storage";
import { formatEur, formatMoney } from "@/lib/format";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { matchedCategoryNames } from "@/lib/categories";
import { CopyableCode } from "@/components/copyable-code";
import { ImageCarouselDialog } from "@/components/image-carousel-dialog";
import { createClient } from "@/lib/supabase/client";
import type { Category, ProductCatalogRow, ProductImage } from "@/lib/supabase/types";

export function ProductCard({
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
  const incomplete = product.image_count === 0;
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
    <Card className="overflow-hidden py-0 gap-0">
      <div className="relative aspect-square w-full cursor-pointer bg-muted" onClick={openCarousel}>
        {imageUrl ? (
          <Image
            src={imageUrl}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, 25vw"
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <ImageOff className="size-8" />
          </div>
        )}
        {incomplete && (
          <Badge variant="destructive" className="absolute left-2 top-2">
            Непълен
          </Badge>
        )}
        {isAdmin && (
          <div
            className="absolute right-2 top-2 rounded bg-background/80 p-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox checked={selected} onCheckedChange={(c) => onToggleSelect(!!c)} />
          </div>
        )}
      </div>
      <CardContent className="flex flex-1 flex-col gap-2 p-3">
        <div>
          <p className="line-clamp-2 text-sm font-medium leading-tight">{product.name}</p>
          <p className="text-xs text-muted-foreground">{product.brand || "—"}</p>
          {categoryNames.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {categoryNames.map((name) => (
                <span key={name} className="text-[11px] text-muted-foreground">
                  {name}
                </span>
              ))}
            </div>
          )}
        </div>

        <p className="text-sm font-medium">
          {product.purchase_price != null ? formatMoney(product.purchase_price) : "без цена"}
        </p>
        {product.sale_price_eur != null && (
          <p className="text-xs text-muted-foreground">{formatEur(product.sale_price_eur)}</p>
        )}

        {variants.some((v) => v.size) && (
          <div className="flex flex-wrap gap-1">
            {variants
              .filter((v) => v.size)
              .map((v) => (
                <Badge key={v.id} variant="outline" className="text-xs font-normal">
                  {normalizeSizeLabel(v.size)}
                </Badge>
              ))}
          </div>
        )}

        {singleVariant && (singleVariant.sku || singleVariant.barcode) && (
          <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
            {singleVariant.sku && <CopyableCode label="SKU" value={singleVariant.sku} />}
            {singleVariant.barcode && <CopyableCode label="Barcode" value={singleVariant.barcode} />}
          </div>
        )}

        {variants.length > 1 && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={(e) => e.stopPropagation()}
              >
                <List className="size-3.5" />
                SKU / Barcode
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 space-y-2" onClick={(e) => e.stopPropagation()}>
              {variants.map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="w-10 shrink-0 font-medium">{normalizeSizeLabel(v.size) || "—"}</span>
                  <div className="flex flex-1 flex-wrap justify-end gap-1">
                    {v.sku && <CopyableCode label="SKU" value={v.sku} />}
                    {v.barcode && <CopyableCode label="Barcode" value={v.barcode} />}
                    {!v.sku && !v.barcode && <span className="text-muted-foreground">—</span>}
                  </div>
                </div>
              ))}
            </PopoverContent>
          </Popover>
        )}

        {isAdmin && (
          <div className="mt-auto flex gap-1 pt-1">
            <Button variant="outline" size="sm" className="flex-1" onClick={onEdit}>
              <Pencil className="size-3.5" />
              Редакция
            </Button>
            <Button variant="outline" size="icon" onClick={onDelete}>
              <Trash2 className="size-3.5 text-destructive" />
            </Button>
          </div>
        )}
      </CardContent>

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
    </Card>
  );
}
