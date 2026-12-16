"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Plus, Search, Upload, Download, Trash2, X, LayoutGrid, List as ListIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { createClient } from "@/lib/supabase/client";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { compareSizes } from "@/lib/sizes";
import { searchTokens } from "@/lib/search";
import { CategoryIcon } from "@/components/category-icon";
import { ProductCard } from "./product-card";
import { ProductListRow } from "./product-list-row";
import { ProductCreateDialog } from "./product-create-dialog";
import { ProductEditDialog } from "./product-edit-dialog";
import { deleteProduct, deleteProducts } from "./actions";
import type { Category, ProductCatalogRow } from "@/lib/supabase/types";

const ANY = "any";
const PAGE_SIZE = 40;

export function ProductsClient({
  initialProducts,
  categories,
  initialBrands,
  isAdmin,
}: {
  initialProducts: ProductCatalogRow[];
  categories: Category[];
  initialBrands: string[];
  isAdmin: boolean;
}) {
  const searchParams = useSearchParams();
  const [products, setProducts] = useState(initialProducts);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get("category") ?? ANY);
  const [brandFilter, setBrandFilter] = useState(ANY);
  const [sizeFilter, setSizeFilter] = useState(ANY);
  const [priceFilter, setPriceFilter] = useState(ANY);
  const [photoFilter, setPhotoFilter] = useState(ANY);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ProductCatalogRow | null>(null);
  const [deleting, setDeleting] = useState<ProductCatalogRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const debouncedSearch = useDebouncedValue(search, 250);

  const sizes = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      for (const v of p.variants) if (v.size) set.add(v.size);
    }
    return Array.from(set).sort(compareSizes);
  }, [products]);

  // initialBrands already covers the whole catalog (see products/page.tsx), not
  // just whatever page is currently loaded -- so the filter list stays complete
  // even before any products have loaded client-side.
  const brands = initialBrands;

  const buildQuery = useCallback(() => {
    const supabase = createClient();
    let query = supabase.from("product_catalog").select("*").order("created_at", { ascending: false });

    for (const token of searchTokens(debouncedSearch)) {
      query = query.ilike("search_text", `%${token}%`);
    }
    if (categoryFilter !== ANY) {
      const category = categories.find((c) => c.id === categoryFilter);
      if (category) query = query.overlaps("tags", category.tag_rules);
    }
    if (brandFilter !== ANY) query = query.eq("brand", brandFilter);
    if (photoFilter === "yes") query = query.gt("image_count", 0);
    if (photoFilter === "no") query = query.eq("image_count", 0);
    if (priceFilter === "yes") query = query.not("purchase_price", "is", null);
    if (priceFilter === "no") query = query.is("purchase_price", null);
    return query;
  }, [debouncedSearch, categoryFilter, brandFilter, priceFilter, photoFilter, categories]);

  // Loads (or reloads from scratch on a filter change) just the first page --
  // fetching hundreds of products with all their images/variants at once is
  // what makes the page janky, so we only ever pull PAGE_SIZE rows at a time
  // and grow the list on scroll instead (see loadMore below).
  const load = useCallback(async () => {
    setLoading(true);
    pageRef.current = 0;
    const { data, error } = await buildQuery().range(0, PAGE_SIZE - 1);
    if (error) {
      toast.error("Грешка при зареждане на продуктите.");
    } else {
      let rows = (data as ProductCatalogRow[]) ?? [];
      setHasMore(rows.length === PAGE_SIZE);
      if (sizeFilter !== ANY) {
        rows = rows.filter((p) => p.variants.some((v) => v.size === sizeFilter));
      }
      setProducts(rows);
    }
    setLoading(false);
  }, [buildQuery, sizeFilter]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = pageRef.current + 1;
    const from = nextPage * PAGE_SIZE;
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (!error) {
      let rows = (data as ProductCatalogRow[]) ?? [];
      setHasMore(rows.length === PAGE_SIZE);
      if (sizeFilter !== ANY) {
        rows = rows.filter((p) => p.variants.some((v) => v.size === sizeFilter));
      }
      pageRef.current = nextPage;
      setProducts((prev) => [...prev, ...rows]);
    }
    setLoadingMore(false);
  }, [buildQuery, hasMore, loadingMore, sizeFilter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetch is the effect's whole purpose
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, categoryFilter, brandFilter, priceFilter, photoFilter, sizeFilter]);

  // Infinite scroll: grow the grid as the sentinel below it enters view.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: "600px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore]);

  async function handleExport() {
    const XLSX = await import("xlsx");
    const rows = products.flatMap((p) =>
      p.variants.length > 0
        ? p.variants.map((v) => ({
            Име: p.name,
            Brand: p.brand ?? "",
            Размер: v.size ?? "",
            SKU: v.sku ?? "",
            Barcode: v.barcode ?? "",
            "Покупна цена": p.purchase_price ?? "",
            "Продажна цена (€)": p.sale_price_eur ?? "",
          }))
        : [
            {
              Име: p.name,
              Brand: p.brand ?? "",
              Размер: "",
              SKU: "",
              Barcode: "",
              "Покупна цена": p.purchase_price ?? "",
              "Продажна цена (€)": p.sale_price_eur ?? "",
            },
          ]
    );
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Продукти");
    XLSX.writeFile(wb, "продукти.xlsx");
  }

  function confirmDelete() {
    if (!deleting) return;
    startDelete(deleting.product_id);
  }

  function startDelete(id: string) {
    deleteProduct(id).then((result) => {
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Продуктът е изтрит.");
        setProducts((ps) => ps.filter((p) => p.product_id !== id));
        setSelected((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
      }
      setDeleting(null);
    });
  }

  function toggleSelect(id: string, checked: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((s) => (s.size === products.length ? new Set() : new Set(products.map((p) => p.product_id))));
  }

  async function confirmBulkDelete() {
    setIsBulkDeleting(true);
    const ids = Array.from(selected);
    const result = await deleteProducts(ids);
    if (result.error) {
      toast.error(result.error);
    } else {
      toast.success(`Изтрити ${ids.length} продукта.`);
      setProducts((ps) => ps.filter((p) => !selected.has(p.product_id)));
      setSelected(new Set());
    }
    setIsBulkDeleting(false);
    setBulkDeleteOpen(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Продукти</h1>
          <p className="text-sm text-muted-foreground">
            {products.length}
            {hasMore ? "+" : ""} продукта {loading && "· зареждане..."}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleExport}>
              <Download className="size-4" />
              Експорт
            </Button>
            <Button variant="outline" asChild>
              <Link href="/products/import">
                <Upload className="size-4" />
                Импорт от Shopify
              </Link>
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              Добави продукт
            </Button>
          </div>
        )}
      </div>

      {isAdmin && selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
          <span className="font-medium">Избрани: {selected.size}</span>
          <Button variant="outline" size="sm" onClick={toggleSelectAll}>
            {selected.size === products.length ? "Размаркирай всички" : "Маркирай всички"}
          </Button>
          <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <Trash2 className="size-3.5" />
            Изтрий избраните
          </Button>
          <Button variant="ghost" size="icon" className="ml-auto" onClick={() => setSelected(new Set())}>
            <X className="size-4" />
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Търси по име, SKU, barcode, brand..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Категория" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Всички категории</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <CategoryIcon name={c.name} className="mr-1.5 inline align-[-3px] text-muted-foreground" />{c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="w-[130px]">
              <SelectValue placeholder="Brand" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Всички brands</SelectItem>
              {brands.map((b) => (
                <SelectItem key={b} value={b}>
                  {b}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={sizeFilter} onValueChange={setSizeFilter}>
            <SelectTrigger className="w-[110px]">
              <SelectValue placeholder="Размер" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Всички размери</SelectItem>
              {sizes.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {isAdmin && (
            <Select value={priceFilter} onValueChange={setPriceFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="Цена" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>С/без цена</SelectItem>
                <SelectItem value="yes">С покупна цена</SelectItem>
                <SelectItem value="no">Без покупна цена</SelectItem>
              </SelectContent>
            </Select>
          )}

          {isAdmin && (
            <Select value={photoFilter} onValueChange={setPhotoFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="Снимка" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>С/без снимка</SelectItem>
                <SelectItem value="yes">Със снимка</SelectItem>
                <SelectItem value="no">Без снимка</SelectItem>
              </SelectContent>
            </Select>
          )}

          <div className="ml-auto flex gap-1 rounded-md border p-0.5">
            <Button
              type="button"
              variant={view === "grid" ? "secondary" : "ghost"}
              size="icon"
              className="size-8"
              onClick={() => setView("grid")}
              title="Мрежа"
            >
              <LayoutGrid className="size-4" />
            </Button>
            <Button
              type="button"
              variant={view === "list" ? "secondary" : "ghost"}
              size="icon"
              className="size-8"
              onClick={() => setView("list")}
              title="Списък"
            >
              <ListIcon className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      {view === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {products.map((p) => (
            <ProductCard
              key={p.product_id}
              product={p}
              categories={categories}
              isAdmin={isAdmin}
              selected={selected.has(p.product_id)}
              onToggleSelect={(checked) => toggleSelect(p.product_id, checked)}
              onEdit={() => setEditing(p)}
              onDelete={() => setDeleting(p)}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          {products.map((p) => (
            <ProductListRow
              key={p.product_id}
              product={p}
              categories={categories}
              isAdmin={isAdmin}
              selected={selected.has(p.product_id)}
              onToggleSelect={(checked) => toggleSelect(p.product_id, checked)}
              onEdit={() => setEditing(p)}
              onDelete={() => setDeleting(p)}
            />
          ))}
        </div>
      )}

      {products.length === 0 && !loading && (
        <p className="py-12 text-center text-sm text-muted-foreground">Няма намерени продукти.</p>
      )}

      <div ref={sentinelRef} className="h-1" />
      {loadingMore && (
        <p className="py-4 text-center text-sm text-muted-foreground">Зареждане на още продукти...</p>
      )}

      {isAdmin && (
        <>
          <ProductCreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={load} />
          <ProductEditDialog
            open={!!editing}
            onOpenChange={(o) => !o && setEditing(null)}
            product={editing}
            onSaved={load}
          />
          <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Изтриване на продукт</AlertDialogTitle>
                <AlertDialogDescription>
                  Сигурни ли сте, че искате да изтриете „{deleting?.name}“? Продуктът ще остане
                  видим в стари заявки, но повече няма да може да се използва в нови.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Отказ</AlertDialogCancel>
                <AlertDialogAction onClick={confirmDelete}>Изтрий</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Изтриване на {selected.size} продукта</AlertDialogTitle>
                <AlertDialogDescription>
                  Сигурни ли сте? Продуктите ще останат видими в стари заявки, но повече няма да
                  могат да се използват в нови.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Отказ</AlertDialogCancel>
                <AlertDialogAction onClick={confirmBulkDelete} disabled={isBulkDeleting}>
                  Изтрий
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
