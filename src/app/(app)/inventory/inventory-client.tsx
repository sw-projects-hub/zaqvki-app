"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Eye,
  EyeOff,
  ShoppingCart,
  PackagePlus,
  RotateCcw,
  SplitSquareHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImageCarouselDialog } from "@/components/image-carousel-dialog";
import { CopyableCode } from "@/components/copyable-code";
import { formatDateTime, formatMoney } from "@/lib/format";
import { normalizeSizeLabel } from "@/lib/sizes";
import { matchedCategories } from "@/lib/categories";
import { CategoryIcon } from "@/components/category-icon";
import { cn } from "@/lib/utils";
import { warehouseColorByKey, warehouseColorFallback } from "@/lib/warehouse-colors";
import { createClient } from "@/lib/supabase/client";
import {
  detectInventoryColumns,
  parseInventoryRows,
  type InventoryFileKind,
  type ParsedInventoryRow,
} from "./parse";
import {
  clearOrderDrafts,
  createRequestWithInventoryItems,
  deleteInventoryUpload,
  hideInventoryVariant,
  syncOrderDrafts,
  toggleInventoryUpload,
  unhideInventoryVariant,
  uploadInventoryFile,
} from "./actions";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { addImportedItems } from "../requests/actions";
import type {
  Category,
  InventoryUpload,
  InventoryUploadType,
  RequestOverviewRow,
  Warehouse,
} from "@/lib/supabase/types";
import type { InventorySummaryRow } from "./aggregate";
import { InventoryTable } from "./inventory-table";
import { MIN_DAY_OF_MONTH, DEFAULT_HORIZON_DAYS, dayOfMonthSofia, restockAlert, splitBalanced, splitBySales, type RestockLevel } from "./restock";

const TYPE_LABEL: Record<InventoryUploadType, string> = {
  warehouse: "Наличности",
  incoming: "Заявка",
};

export function InventoryClient({
  uploads,
  summary,
  categories,
  draftRequests,
  hiddenVariantIds,
  orderDrafts,
  warehouses,
}: {
  uploads: InventoryUpload[];
  summary: InventorySummaryRow[];
  categories: Category[];
  draftRequests: RequestOverviewRow[];
  hiddenVariantIds: string[];
  orderDrafts: { variantId: string; warehouseId: string; quantity: number }[];
  warehouses: Warehouse[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<Set<string>>(new Set());
  // orderQty[variantId][warehouseId] = qty string
  const [orderQty, setOrderQty] = useState<Record<string, Record<string, string>>>(() => {
    const init: Record<string, Record<string, string>> = {};
    for (const d of orderDrafts) {
      init[d.variantId] = { ...init[d.variantId], [d.warehouseId]: String(d.quantity) };
    }
    return init;
  });
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set(hiddenVariantIds));
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkQtyValue, setBulkQtyValue] = useState("");
  const [splitOpen, setSplitOpen] = useState(false);
  const [deleting, setDeleting] = useState<InventoryUpload | null>(null);
  const [preview, setPreview] = useState<{
    kind: InventoryFileKind;
    fileName: string;
    rows: ParsedInventoryRow[];
  } | null>(null);
  // Which warehouse the file being previewed belongs to -- always an explicit
  // pick (no default) when there's more than one, so a file can't silently
  // land in the wrong warehouse.
  const [uploadWarehouseId, setUploadWarehouseId] = useState("");
  // "split" shows every warehouse side by side; a warehouse id shows just that one.
  const [view, setView] = useState<string>("split");
  // "all" | "empty" (нищо на склад) | "empty-noincoming" (нищо на склад и няма входящи)
  const [stockFilter, setStockFilter] = useState<string>("all");
  // Whether the cross-warehouse "Общо / Продадени" columns are shown; the
  // choice sticks between visits.
  const [showCombined, setShowCombined] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved preference after hydration
    if (localStorage.getItem("inventory-show-combined") === "0") setShowCombined(false);
  }, []);
  function changeShowCombined(checked: boolean) {
    setShowCombined(checked);
    localStorage.setItem("inventory-show-combined", checked ? "1" : "0");
  }
  const [showRestock, setShowRestock] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved preference after hydration
    if (localStorage.getItem("inventory-show-restock") === "0") setShowRestock(false);
  }, []);
  type SortMode = "name" | "urgency" | "qty";
  const [sortMode, setSortMode] = useState<SortMode>("name");
  useEffect(() => {
    const saved = localStorage.getItem("inventory-sort");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved preference after hydration
    if (saved === "urgency" || saved === "qty") setSortMode(saved);
  }, []);
  function changeSortMode(v: string) {
    setSortMode(v as SortMode);
    localStorage.setItem("inventory-sort", v);
  }
  const [restockHorizon, setRestockHorizon] = useState(DEFAULT_HORIZON_DAYS);
  useEffect(() => {
    const saved = Number(localStorage.getItem("inventory-restock-horizon"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved preference after hydration
    if (Number.isInteger(saved) && saved >= 1 && saved <= 180) setRestockHorizon(saved);
  }, []);
  function changeRestockHorizon(raw: string) {
    const n = Math.min(180, Math.max(1, Math.round(Number(raw)) || DEFAULT_HORIZON_DAYS));
    setRestockHorizon(n);
    localStorage.setItem("inventory-restock-horizon", String(n));
  }
  function changeShowRestock(checked: boolean) {
    setShowRestock(checked);
    localStorage.setItem("inventory-show-restock", checked ? "1" : "0");
  }
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [requestMode, setRequestMode] = useState<"new" | "existing">("new");
  const [newRequestName, setNewRequestName] = useState("");
  const [newRequestBudget, setNewRequestBudget] = useState("");
  const [existingRequestId, setExistingRequestId] = useState("");
  const [carouselRow, setCarouselRow] = useState<InventorySummaryRow | null>(null);
  const [carouselPaths, setCarouselPaths] = useState<string[] | null>(null);
  const [isPending, startTransition] = useTransition();
  const warehouseInputRef = useRef<HTMLInputElement>(null);
  const incomingInputRef = useRef<HTMLInputElement>(null);
  const isFirstOrderSync = useRef(true);

  // Persist the "Поръчай" quantities so they survive a reload/tab switch
  // instead of disappearing the moment the component unmounts.
  const debouncedOrderQty = useDebouncedValue(orderQty, 800);
  useEffect(() => {
    if (isFirstOrderSync.current) {
      isFirstOrderSync.current = false;
      return;
    }
    const entries: { variantId: string; warehouseId: string; quantity: number }[] = [];
    for (const [variantId, byWarehouse] of Object.entries(debouncedOrderQty)) {
      for (const [warehouseId, v] of Object.entries(byWarehouse)) {
        entries.push({ variantId, warehouseId, quantity: Math.max(0, parseInt(v, 10) || 0) });
      }
    }
    syncOrderDrafts(entries);
  }, [debouncedOrderQty]);

  const setVariantWarehouseQty = useCallback((variantId: string, warehouseId: string, value: string) => {
    setOrderQty((q) => ({ ...q, [variantId]: { ...q[variantId], [warehouseId]: value } }));
  }, []);

  async function handleFile(kind: InventoryFileKind, file: File) {
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];

      // Some warehouse/order exports ship a stale "!ref" dimension (e.g.
      // claiming only the header row exists) even though the cells beyond
      // it are populated -- sheet_to_json trusts "!ref" and silently
      // returns zero rows in that case, so recompute it from the actual
      // cells before parsing.
      let minRow = Infinity, minCol = Infinity, maxRow = 0, maxCol = 0;
      for (const key of Object.keys(sheet)) {
        if (key[0] === "!") continue;
        const cell = XLSX.utils.decode_cell(key);
        if (cell.r < minRow) minRow = cell.r;
        if (cell.c < minCol) minCol = cell.c;
        if (cell.r > maxRow) maxRow = cell.r;
        if (cell.c > maxCol) maxCol = cell.c;
      }
      if (minRow !== Infinity) {
        sheet["!ref"] = XLSX.utils.encode_range({
          s: { r: minRow, c: minCol },
          e: { r: maxRow, c: maxCol },
        });
      }

      const rows = XLSX.utils.sheet_to_json<Record<string, string | number>>(sheet, { defval: "" });

      if (rows.length === 0) {
        toast.error("Файлът е празен.");
        return;
      }

      const headers = Object.keys(rows[0]);
      const columns = detectInventoryColumns(headers, kind);
      if (!columns.sku) {
        toast.error("Не разпознах колона за SKU в този файл.");
        return;
      }

      const parsed = parseInventoryRows(rows, columns);
      if (parsed.length === 0) {
        toast.error("Няма разпознаваеми редове в файла.");
        return;
      }

      setUploadWarehouseId(warehouses.length === 1 ? warehouses[0].id : "");
      setPreview({ kind, fileName: file.name, rows: parsed });
    } catch {
      toast.error("Грешка при четене на файла.");
    }
  }

  function confirmUpload() {
    if (!preview) return;
    if (!uploadWarehouseId) {
      toast.error("Изберете склад.");
      return;
    }
    startTransition(async () => {
      const result = await uploadInventoryFile(preview.kind, uploadWarehouseId, preview.fileName, preview.rows);
      if (result.error) {
        toast.error(result.error);
      } else {
        const whName = warehouses.find((w) => w.id === uploadWarehouseId)?.name ?? "";
        toast.success(`Качени ${preview.rows.length} реда от „${preview.fileName}“ (${whName}).`);
        setPreview(null);
      }
    });
  }

  function toggleUpload(upload: InventoryUpload, enabled: boolean) {
    startTransition(async () => {
      const result = await toggleInventoryUpload(upload.id, enabled);
      if (result.error) toast.error(result.error);
    });
  }

  function submitDelete() {
    if (!deleting) return;
    startTransition(async () => {
      const result = await deleteInventoryUpload(deleting.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Файлът е изтрит.");
        setDeleting(null);
      }
    });
  }

  const hideRow = useCallback((variantId: string) => {
    setHiddenIds((s) => new Set(s).add(variantId));
    startTransition(async () => {
      const result = await hideInventoryVariant(variantId);
      if (result.error) toast.error(result.error);
    });
  }, []);

  const unhideRow = useCallback((variantId: string) => {
    setHiddenIds((s) => {
      const next = new Set(s);
      next.delete(variantId);
      return next;
    });
    startTransition(async () => {
      const result = await unhideInventoryVariant(variantId);
      if (result.error) toast.error(result.error);
    });
  }, []);

  const toggleSelect = useCallback((variantId: string, checked: boolean) => {
    setSelectedIds((s) => {
      const next = new Set(s);
      if (checked) next.add(variantId);
      else next.delete(variantId);
      return next;
    });
  }, []);

  function toggleSelectAll(ids: string[], checked: boolean) {
    setSelectedIds((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function bulkHide() {
    const toHide = Array.from(selectedIds).filter((id) => !hiddenIds.has(id));
    if (toHide.length === 0) return;
    setHiddenIds((s) => new Set([...s, ...toHide]));
    startTransition(async () => {
      await Promise.all(toHide.map((id) => hideInventoryVariant(id)));
    });
    toast.success(`Скрити ${toHide.length} артикула.`);
  }

  function bulkUnhide() {
    const toShow = Array.from(selectedIds).filter((id) => hiddenIds.has(id));
    if (toShow.length === 0) return;
    setHiddenIds((s) => {
      const next = new Set(s);
      for (const id of toShow) next.delete(id);
      return next;
    });
    startTransition(async () => {
      await Promise.all(toShow.map((id) => unhideInventoryVariant(id)));
    });
    toast.success(`Показани ${toShow.length} артикула.`);
  }

  function applyBulkQty(warehouseId: string) {
    const n = Math.max(0, parseInt(bulkQtyValue, 10) || 0);
    if (n <= 0) {
      toast.error("Въведете бройка.");
      return;
    }
    setOrderQty((q) => {
      const next = { ...q };
      for (const id of selectedIds) next[id] = { ...next[id], [warehouseId]: String(n) };
      return next;
    });
    setBulkQtyValue("");
    const wh = warehouses.find((w) => w.id === warehouseId);
    toast.success(`Приложена бройка ${n} (${wh?.name ?? ""}) за ${selectedIds.size} артикула.`);
  }

  // Floors each warehouse's share of the row's current total (summed across
  // whatever's already entered), then hands the remainder to favorWarehouseId
  // first -- so e.g. 9 split in Словакия's favor becomes 4/5.
  function splitQuantityEvenly(favorWarehouseId: string | null) {
    const warehouseIds = warehouses.map((w) => w.id);
    if (warehouseIds.length < 2) return;
    const targets = selectedIds.size > 0 ? summary.filter((r) => selectedIds.has(r.variant.id)) : summary;

    const next = { ...orderQty };
    let affected = 0;
    for (const row of targets) {
      const current = orderQty[row.variant.id] ?? {};
      const total = warehouseIds.reduce(
        (sum, id) => sum + Math.max(0, parseInt(current[id] ?? "", 10) || 0),
        0
      );
      if (total <= 0) continue;

      const base = Math.floor(total / warehouseIds.length);
      let remainder = total % warehouseIds.length;
      const order = favorWarehouseId
        ? [favorWarehouseId, ...warehouseIds.filter((id) => id !== favorWarehouseId)]
        : warehouseIds;
      const split: Record<string, number> = {};
      for (const id of warehouseIds) split[id] = base;
      for (const id of order) {
        if (remainder <= 0) break;
        split[id] += 1;
        remainder -= 1;
      }

      next[row.variant.id] = { ...next[row.variant.id] };
      for (const id of warehouseIds) next[row.variant.id][id] = String(split[id]);
      affected += 1;
    }

    if (affected === 0) {
      toast.error("Няма артикули с въведени бройки за разделяне.");
      return;
    }
    setOrderQty(next);
    toast.success(`Разпределени бройки за ${affected} артикул${affected === 1 ? "" : "а"}.`);
  }

  const openCarousel = useCallback((row: InventorySummaryRow) => {
    if (row.product.image_count === 0) return;
    setCarouselRow(row);
    setCarouselPaths(null);
    const supabase = createClient();
    supabase
      .from("product_images")
      .select("storage_path")
      .eq("product_id", row.product.product_id)
      .order("sort_order", { ascending: true })
      .then(({ data }) => {
        setCarouselPaths((data ?? []).map((d) => d.storage_path as string));
      });
  }, []);

  const warehouseUploads = uploads.filter((u) => u.type === "warehouse");
  const incomingUploads = uploads.filter((u) => u.type === "incoming");

  const filteredSummary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.filter((r) => {
      if (categoryFilter.size > 0) {
        const rowCategories = matchedCategories(r.product.tags, categories);
        if (!rowCategories.some((c) => categoryFilter.has(c.id))) return false;
      }
      if (stockFilter !== "all") {
        // Looks only at the warehouse(s) currently on screen.
        let onHand = 0;
        let incoming = 0;
        for (const wh of warehouses) {
          if (view !== "split" && wh.id !== view) continue;
          const st = r.byWarehouse[wh.id];
          if (!st) continue;
          onHand += st.warehouseQty;
          incoming += st.incomingQty;
        }
        if (onHand > 0) return false;
        if (stockFilter === "empty-noincoming" && incoming > 0) return false;
      }
      if (!q) return true;
      return (
        r.product.name.toLowerCase().includes(q) ||
        (r.variant.sku ?? "").toLowerCase().includes(q) ||
        (r.variant.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [summary, search, categoryFilter, categories, stockFilter, view, warehouses]);

  const selectedHiddenCount = useMemo(
    () => Array.from(selectedIds).filter((id) => hiddenIds.has(id)).length,
    [selectedIds, hiddenIds]
  );

  // Restock signals use the month-to-date sales as of the newest enabled
  // warehouse file, so a stale upload isn't judged against today's date.
  const restockDay = useMemo(() => {
    const newest = uploads
      .filter((u) => u.type === "warehouse" && u.enabled)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return newest ? dayOfMonthSofia(newest.created_at) : null;
  }, [uploads]);
  const restockWaiting = restockDay !== null && restockDay < MIN_DAY_OF_MONTH;
  const activeRestockDay = showRestock && restockDay !== null && !restockWaiting ? restockDay : null;

  // Restock sorting reorders the list by the same signal that colors it, so it
  // only applies while signals are active; otherwise the usual name order stays.
  const sortedSummary = useMemo(() => {
    if (sortMode === "name" || activeRestockDay === null) return filteredSummary;
    const LEVEL_ORDER: Record<RestockLevel | "none", number> = { urgent: 0, soon: 1, watch: 2, none: 3 };
    const decorated = filteredSummary.map((row, index) => {
      let total = 0;
      let sold = 0;
      for (const st of Object.values(row.byWarehouse)) {
        total += st.totalQty;
        sold += st.monthSales;
      }
      const alert = restockAlert(total, sold, activeRestockDay, restockHorizon);
      return { row, index, alert };
    });
    decorated.sort((a, b) => {
      if (sortMode === "qty") {
        return (b.alert?.suggestedQty ?? -1) - (a.alert?.suggestedQty ?? -1) || a.index - b.index;
      }
      const la = LEVEL_ORDER[a.alert?.level ?? "none"];
      const lb = LEVEL_ORDER[b.alert?.level ?? "none"];
      return la - lb || (a.alert?.coverDays ?? 0) - (b.alert?.coverDays ?? 0) || a.index - b.index;
    });
    return decorated.map((d) => d.row);
  }, [filteredSummary, sortMode, activeRestockDay, restockHorizon]);

  // The red + orange rows currently on screen (same filters, hidden ones
  // excluded), with how many to order for each.
  const recommended = useMemo(() => {
    if (activeRestockDay === null) return [];
    const out: { row: InventorySummaryRow; qty: number }[] = [];
    for (const row of filteredSummary) {
      if (hiddenIds.has(row.variant.id)) continue;
      let total = 0;
      let sold = 0;
      for (const st of Object.values(row.byWarehouse)) {
        total += st.totalQty;
        sold += st.monthSales;
      }
      const alert = restockAlert(total, sold, activeRestockDay, restockHorizon);
      if (alert && alert.level !== "watch" && alert.suggestedQty > 0) out.push({ row, qty: alert.suggestedQty });
    }
    return out;
  }, [filteredSummary, hiddenIds, activeRestockDay, restockHorizon]);

  // Which warehouse(s) "Зареди препоръчани" fills, and how a quantity is
  // spread when it's both.
  type LoadMode = "sales" | "even" | "stock" | "cover";
  const [loadOpen, setLoadOpen] = useState(false);
  const [loadTargetChoice, setLoadTarget] = useState<string>("both");
  // With a single warehouse there is no "both", so it is the target.
  const loadTarget = warehouses.length < 2 ? (warehouses[0]?.id ?? "both") : loadTargetChoice;
  const [loadMode, setLoadMode] = useState<LoadMode>("cover");

  // Fills "Поръчай" with the recommended quantities. The recommendation is
  // for both warehouses together, so it's either given wholly to one
  // warehouse or spread between them (by sales share, evenly, or balancing
  // what each ends up with). Replaces whatever was typed for those rows;
  // every other row is left alone.
  function loadRecommended() {
    if (recommended.length === 0) {
      toast.error("Няма препоръчани за зареждане (червени или оранжеви) артикули.");
      return;
    }
    const warehouseIds = warehouses.map((w) => w.id);
    setOrderQty((q) => {
      const next = { ...q };
      for (const { row, qty } of recommended) {
        let split: Record<string, number>;
        if (loadTarget !== "both") {
          split = Object.fromEntries(warehouseIds.map((id) => [id, id === loadTarget ? qty : 0]));
        } else {
          const stock: Record<string, number> = {};
          const sales: Record<string, number> = {};
          for (const id of warehouseIds) {
            stock[id] = row.byWarehouse[id]?.totalQty ?? 0;
            sales[id] = row.byWarehouse[id]?.monthSales ?? 0;
          }
          split =
            loadMode === "sales"
              ? splitBySales(qty, warehouseIds, sales)
              : loadMode === "even"
                ? splitBalanced(qty, warehouseIds, Object.fromEntries(warehouseIds.map((id) => [id, 0])), null)
                : loadMode === "stock"
                  ? splitBalanced(qty, warehouseIds, stock, null)
                  : splitBalanced(qty, warehouseIds, stock, sales);
        }
        next[row.variant.id] = {
          ...next[row.variant.id],
          ...Object.fromEntries(warehouseIds.map((id) => [id, String(split[id])])),
        };
      }
      return next;
    });
    setLoadOpen(false);
    toast.success(
      `Заредени препоръчани бройки за ${recommended.length} артикул${recommended.length === 1 ? "" : "а"} (${recommended.reduce((s, r) => s + r.qty, 0)} бр.).`
    );
  }

  const shownWarehouses = useMemo(
    () => (view === "split" ? warehouses : warehouses.filter((w) => w.id === view)),
    [view, warehouses]
  );

  const orderRows = useMemo(() => {
    const rows: { row: InventorySummaryRow; warehouseId: string; qty: number }[] = [];
    for (const row of summary) {
      for (const wh of warehouses) {
        const qty = Math.max(0, parseInt(orderQty[row.variant.id]?.[wh.id] ?? "", 10) || 0);
        if (qty > 0) rows.push({ row, warehouseId: wh.id, qty });
      }
    }
    return rows;
  }, [summary, orderQty, warehouses]);
  const orderTotalQty = useMemo(() => orderRows.reduce((sum, r) => sum + r.qty, 0), [orderRows]);
  const orderTotalsByWarehouse = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const r of orderRows) totals[r.warehouseId] = (totals[r.warehouseId] ?? 0) + r.qty;
    return totals;
  }, [orderRows]);
  // Total pieces of a product currently entered across all its sizes and
  // warehouses combined, shown once per product as a quick "how many total"
  // check while ordering across several sizes.
  const productOrderTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of orderRows) {
      map.set(r.row.product.product_id, (map.get(r.row.product.product_id) ?? 0) + r.qty);
    }
    return map;
  }, [orderRows]);

  // "Рестартирай": zeroes the typed "Поръчай" quantities -- for the marked
  // rows, or for every row when nothing is marked. Always behind a confirm.
  const [resetOpen, setResetOpen] = useState(false);
  const resetInfo = useMemo(() => {
    const scope = selectedIds.size > 0 ? selectedIds : null;
    let items = 0;
    let pieces = 0;
    for (const [variantId, byWarehouse] of Object.entries(orderQty)) {
      if (scope && !scope.has(variantId)) continue;
      let rowPieces = 0;
      for (const v of Object.values(byWarehouse)) rowPieces += Math.max(0, parseInt(v, 10) || 0);
      if (rowPieces > 0) {
        items += 1;
        pieces += rowPieces;
      }
    }
    return { items, pieces, scoped: scope !== null };
  }, [orderQty, selectedIds]);

  function confirmReset() {
    const scope = selectedIds.size > 0 ? selectedIds : null;
    setOrderQty((q) => {
      if (!scope) return {};
      const next = { ...q };
      for (const id of scope) delete next[id];
      return next;
    });
    setResetOpen(false);
    toast.success(
      `Рестартирани ${resetInfo.items} артикул${resetInfo.items === 1 ? "" : "а"} (${resetInfo.pieces} бр. → 0).`
    );
  }

  function openOrderDialog() {
    if (orderRows.length === 0) {
      toast.error("Въведете поне една бройка за поръчване.");
      return;
    }
    setRequestMode(draftRequests.length > 0 ? "existing" : "new");
    setExistingRequestId(draftRequests[0]?.request_id ?? "");
    setNewRequestName("");
    setNewRequestBudget("");
    setOrderDialogOpen(true);
  }

  function submitOrder() {
    const rows = orderRows.map((r) => ({
      product: r.row.product,
      variant: r.row.variant,
      warehouseId: r.warehouseId,
      quantity: r.qty,
    }));

    if (requestMode === "new") {
      if (!newRequestName.trim()) {
        toast.error("Въведете име на заявката.");
        return;
      }
      startTransition(async () => {
        const result = await createRequestWithInventoryItems(
          newRequestName,
          Number(newRequestBudget) || 0,
          rows
        );
        if (result?.error) toast.error(result.error);
      });
    } else {
      const target = draftRequests.find((r) => r.request_id === existingRequestId);
      if (!target) {
        toast.error("Изберете заявка.");
        return;
      }
      startTransition(async () => {
        const result = await addImportedItems(
          target.current_version_id,
          target.request_id,
          rows.map((r) => ({ ...r, unitPrice: r.product.purchase_price }))
        );
        if (result.error) {
          toast.error(result.error);
        } else {
          toast.success(`Добавени в „${target.name}“.`);
          setOrderDialogOpen(false);
          setOrderQty({});
          await clearOrderDrafts(rows.map((r) => ({ variantId: r.variant.id, warehouseId: r.warehouseId })));
          router.push(`/requests/${target.request_id}`);
        }
      });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Наличности</h1>
          <p className="text-sm text-muted-foreground">
            Сборувани наличности от склада и входящи заявки, само за продукти от каталога.
          </p>
        </div>
        <div>
          <input
            ref={warehouseInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile("warehouse", file);
              e.target.value = "";
            }}
          />
          <input
            ref={incomingInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile("incoming", file);
              e.target.value = "";
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Upload className="size-4" />
                Качи файл
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => warehouseInputRef.current?.click()}>
                Наличности от склад
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => incomingInputRef.current?.click()}>
                Входяща заявка
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {(warehouseUploads.length > 0 || incomingUploads.length > 0) && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <UploadGroup
              title="Наличности от склада"
              uploads={warehouseUploads}
              warehouses={warehouses}
              onToggle={toggleUpload}
              onDelete={setDeleting}
            />
            <UploadGroup
              title="Заявки"
              uploads={incomingUploads}
              warehouses={warehouses}
              onToggle={toggleUpload}
              onDelete={setDeleting}
            />
          </CardContent>
        </Card>
      )}

      <Card className="overflow-visible">
        <CardContent className="space-y-3 p-4">
          <div className="sticky top-14 z-20 -mx-4 space-y-3 bg-card px-4 pb-3">
            {/* Ред 1: какво виждам (търсене, филтри, склад, сортиране) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  placeholder="Търси по продукт, SKU, barcode..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-64"
                />
                <CategoryMultiSelect
                  categories={categories}
                  selected={categoryFilter}
                  onChange={setCategoryFilter}
                />
                <Select value={stockFilter} onValueChange={setStockFilter}>
                  <SelectTrigger className="w-52" aria-label="Филтър по наличност">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Наличност: всички</SelectItem>
                    <SelectItem value="empty">Без наличност (0 на склад)</SelectItem>
                    <SelectItem value="empty-noincoming">0 на склад и без входящи</SelectItem>
                  </SelectContent>
                </Select>
                {warehouses.length >= 2 && (
                  <Tabs value={view} onValueChange={setView}>
                    <TabsList>
                      <TabsTrigger value="split">Двата склада</TabsTrigger>
                      {warehouses.map((wh) => (
                        <TabsTrigger key={wh.id} value={wh.id}>
                          {wh.name}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}
              </div>
              <Select value={sortMode} onValueChange={changeSortMode}>
                <SelectTrigger className="w-56" title={activeRestockDay === null ? "Сортирането по препоръка работи, когато сигналите са активни." : undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Сортиране: по име</SelectItem>
                  <SelectItem value="urgency">Първо най-спешните</SelectItem>
                  <SelectItem value="qty">Най-много за зареждане</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Ред 2: изглед и сигнали (вляво) | действия с поръчката (вдясно) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {warehouses.length >= 2 && (
                  <div className="flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm">
                    <Switch id="show-combined" checked={showCombined} onCheckedChange={changeShowCombined} />
                    <Label htmlFor="show-combined" className="cursor-pointer font-normal">
                      Общо за двата склада
                    </Label>
                  </div>
                )}
                <div
                  className="flex items-center gap-2 h-8 rounded-lg border px-2.5 text-sm"
                  title={`Темпо на продажби от началото на месеца; гледаме ${restockHorizon} дни напред, двата склада общо.`}
                >
                  <Switch id="show-restock" checked={showRestock} onCheckedChange={changeShowRestock} />
                  <Label htmlFor="show-restock" className="cursor-pointer font-normal">
                    Сигнали за зареждане
                  </Label>
                  {showRestock && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span>за</span>
                      <Input
                        type="number"
                        min={1}
                        max={180}
                        defaultValue={restockHorizon}
                        key={restockHorizon}
                        onBlur={(e) => changeRestockHorizon(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        className="h-7 w-16 px-1.5 text-center"
                        aria-label="Дни напред"
                      />
                      <span>дни напред</span>
                    </div>
                  )}
                  {showRestock && restockWaiting && (
                    <span className="text-xs text-muted-foreground">(от {MIN_DAY_OF_MONTH}-о число)</span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {warehouses.length >= 2 && (
                  <Popover open={splitOpen} onOpenChange={setSplitOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline">
                        <SplitSquareHorizontal className="size-4" />
                        Раздели поравно
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-60 p-2" align="end">
                      <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                        {selectedIds.size > 0
                          ? `Само за маркираните (${selectedIds.size})`
                          : "За всички артикули"}
                      </p>
                      <div className="space-y-0.5">
                        {warehouses.map((wh) => (
                          <Button
                            key={wh.id}
                            variant="ghost"
                            className="w-full justify-start"
                            onClick={() => {
                              splitQuantityEvenly(wh.id);
                              setSplitOpen(false);
                            }}
                          >
                            В полза на {wh.name}
                          </Button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
                <Popover open={loadOpen} onOpenChange={setLoadOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={recommended.length === 0}
                      title={
                        activeRestockDay === null
                          ? "Нужни са активни сигнали за зареждане."
                          : "Попълва „Поръчай“ с препоръчаното за червените и оранжевите артикули."
                      }
                    >
                      <PackagePlus className="size-4" />
                      Зареди препоръчани ({recommended.length})
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 space-y-3" align="end">
                    <div className="space-y-1.5">
                      <Label>За кой склад</Label>
                      <Select value={loadTarget} onValueChange={setLoadTarget}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {warehouses.length >= 2 && <SelectItem value="both">И двата (разпредели)</SelectItem>}
                          {warehouses.map((w) => (
                            <SelectItem key={w.id} value={w.id}>
                              Само {w.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {loadTarget === "both" && warehouses.length >= 2 && (
                      <div className="space-y-1.5">
                        <Label>Как да се разпредели</Label>
                        <Select value={loadMode} onValueChange={(v) => setLoadMode(v as LoadMode)}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="cover">Баланс по покритие (дни)</SelectItem>
                            <SelectItem value="stock">Баланс по наличност</SelectItem>
                            <SelectItem value="sales">Според продажбите на склада</SelectItem>
                            <SelectItem value="even">Поравно</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          {loadMode === "cover" &&
                            "Дава повече на склада, който ще свърши по-рано при собственото си темпо на продажби, така че двата да стигнат за равен брой дни."}
                          {loadMode === "stock" &&
                            "Първо допълва склада с по-малко бройки, докато наличностите (с входящите) се изравнят."}
                          {loadMode === "sales" &&
                            "Дели пропорционално на това колко е продал всеки склад този месец, без да гледа какво има вече."}
                          {loadMode === "even" && "Дели на равни части между складовете."}
                        </p>
                      </div>
                    )}
                    <Button className="w-full" onClick={loadRecommended}>
                      Зареди ({recommended.length} арт., {recommended.reduce((sum, r) => sum + r.qty, 0)} бр.)
                    </Button>
                  </PopoverContent>
                </Popover>
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={resetInfo.items === 0}
                  onClick={() => setResetOpen(true)}
                  title={
                    resetInfo.scoped
                      ? "Занулява въведените бройки за маркираните артикули."
                      : "Занулява въведените бройки за всички артикули."
                  }
                >
                  <RotateCcw className="size-4" />
                  Рестартирай{resetInfo.items > 0 ? ` (${resetInfo.items})` : ""}
                </Button>
                <Button onClick={openOrderDialog} disabled={orderRows.length === 0}>
                  <ShoppingCart className="size-4" />
                  Поръчай ({orderTotalQty} бр.)
                </Button>
              </div>
            </div>

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span className="font-medium">Маркирани: {selectedIds.size}</span>
                <Button variant="outline" size="sm" onClick={bulkHide}>
                  <EyeOff className="size-3.5" />
                  Скрий
                </Button>
                {selectedHiddenCount > 0 && (
                  <Button variant="outline" size="sm" onClick={bulkUnhide}>
                    <Eye className="size-3.5" />
                    Покажи
                  </Button>
                )}
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={0}
                    value={bulkQtyValue}
                    onChange={(e) => setBulkQtyValue(e.target.value)}
                    placeholder="Бр."
                    className="h-8 w-20"
                  />
                  {warehouses.map((wh) => (
                    <Button key={wh.id} variant="outline" size="sm" onClick={() => applyBulkQty(wh.id)}>
                      Приложи за {wh.name}
                    </Button>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-muted-foreground"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Изчисти маркирането
                </Button>
              </div>
            )}
          </div>

          {warehouses.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Няма настроени складове. Добавете поне един от Настройки.
            </p>
          ) : (
            <InventoryTable
              warehouses={shownWarehouses}
              rows={sortedSummary}
              hiddenIds={hiddenIds}
              selectedIds={selectedIds}
              orderQty={orderQty}
              orderTotalsByWarehouse={orderTotalsByWarehouse}
              productOrderTotals={productOrderTotals}
              totalRowCount={summary.length}
              showCombined={showCombined}
              restockDay={activeRestockDay}
              restockHorizon={restockHorizon}
              onToggleSelect={toggleSelect}
              onToggleSelectAll={toggleSelectAll}
              onOrderChange={setVariantWarehouseQty}
              onImageClick={openCarousel}
              onHide={hideRow}
              onUnhide={unhideRow}
            />
          )}
        </CardContent>
      </Card>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Преглед: {preview?.fileName}</DialogTitle>
          </DialogHeader>
          {preview && (
            <div className="space-y-2 text-sm">
              <p>
                Тип: <span className="font-medium">{TYPE_LABEL[preview.kind]}</span>
              </p>
              <div className="space-y-1.5 pb-1">
                <Label>Склад</Label>
                <Select value={uploadWarehouseId} onValueChange={setUploadWarehouseId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Избери склад..." />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p>
                Разпознати редове: <span className="font-medium">{preview.rows.length}</span>
              </p>
              <p>
                Обща бройка:{" "}
                <span className="font-medium">
                  {preview.rows.reduce((s, r) => s + r.quantity, 0)}
                </span>
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Отказ
            </Button>
            <Button onClick={confirmUpload} disabled={isPending || !uploadWarehouseId}>
              {isPending ? "Качване..." : "Качи"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Рестартиране на поръчката</AlertDialogTitle>
            <AlertDialogDescription>
              {resetInfo.scoped
                ? `Бройките в „Поръчай“ за ${resetInfo.items} маркиран${resetInfo.items === 1 ? " артикул" : "и артикула"} (${resetInfo.pieces} бр.) ще бъдат занулени.`
                : `Няма маркирани артикули, затова ще бъдат занулени бройките в „Поръчай“ за ВСИЧКИ ${resetInfo.items} артикула с поръчка (${resetInfo.pieces} бр.) — и за тези, които в момента не се виждат заради търсене или филтри. Самите артикули не се променят и не се скриват.`}{" "}
              Бройките не могат да се върнат.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmReset}>
              Да, рестартирай
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Изтриване на файл</AlertDialogTitle>
            <AlertDialogDescription>
              Сигурни ли сте, че искате да изтриете „{deleting?.file_name}“? Количествата от него
              ще престанат да се броят.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={submitDelete} disabled={isPending}>
              Изтрий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={orderDialogOpen} onOpenChange={setOrderDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Поръчай {orderTotalQty} бр. ({orderRows.length} реда)
            </DialogTitle>
          </DialogHeader>

          <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2 text-sm">
            {orderRows.map((r) => (
              <div key={`${r.row.variant.id}:${r.warehouseId}`} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {r.row.product.name}
                  {r.row.variant.size ? ` (${normalizeSizeLabel(r.row.variant.size)})` : ""}
                  {" · "}
                  {warehouses.find((w) => w.id === r.warehouseId)?.name}
                </span>
                <span className="shrink-0 font-medium">{r.qty} бр.</span>
              </div>
            ))}
          </div>

          <Tabs value={requestMode} onValueChange={(v) => setRequestMode(v as "new" | "existing")}>
            <TabsList className="w-full">
              <TabsTrigger value="existing" disabled={draftRequests.length === 0} className="flex-1">
                Съществуваща заявка
              </TabsTrigger>
              <TabsTrigger value="new" className="flex-1">
                Нова заявка
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {requestMode === "existing" ? (
            draftRequests.length > 0 ? (
              <div className="space-y-2">
                <Label>Заявка (чернова)</Label>
                <Select value={existingRequestId} onValueChange={setExistingRequestId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Избери заявка..." />
                  </SelectTrigger>
                  <SelectContent>
                    {draftRequests.map((r) => (
                      <SelectItem key={r.request_id} value={r.request_id}>
                        №{r.request_number} · {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Няма чернови заявки.</p>
            )
          ) : (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="inv-req-name">Име на заявката</Label>
                <Input
                  id="inv-req-name"
                  value={newRequestName}
                  onChange={(e) => setNewRequestName(e.target.value)}
                  placeholder="напр. Зареждане Outlet - Август"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="inv-req-budget">Общ бюджет ($)</Label>
                <Input
                  id="inv-req-budget"
                  type="number"
                  step="0.01"
                  value={newRequestBudget}
                  onChange={(e) => setNewRequestBudget(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOrderDialogOpen(false)}>
              Отказ
            </Button>
            <Button onClick={submitOrder} disabled={isPending}>
              {isPending
                ? "Изпращане..."
                : requestMode === "new"
                  ? "Създай заявка"
                  : "Добави в заявката"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCarouselDialog
        open={!!carouselRow}
        onOpenChange={(o) => !o && setCarouselRow(null)}
        storagePaths={
          carouselPaths ??
          (carouselRow?.product.primary_image_path ? [carouselRow.product.primary_image_path] : [])
        }
        title={carouselRow?.product.name ?? ""}
        info={
          carouselRow && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                {carouselRow.product.purchase_price != null
                  ? formatMoney(carouselRow.product.purchase_price)
                  : "без цена"}
              </p>
              <div className="space-y-1.5 text-sm">
                {carouselRow.product.variants.map((v) => (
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
          )
        }
      />
    </div>
  );
}

function CategoryMultiSelect({
  categories,
  selected,
  onChange,
}: {
  categories: Category[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [open, setOpen] = useState(false);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="justify-between font-normal">
          {selected.size === 0 ? "Всички категории" : `Категории (${selected.size})`}
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <div className="max-h-72 space-y-0.5 overflow-y-auto">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <Check className={cn("size-4 shrink-0", selected.has(c.id) ? "opacity-100" : "opacity-0")} />
              <CategoryIcon name={c.name} className="text-muted-foreground" />
              {c.name}
            </button>
          ))}
        </div>
        {selected.size > 0 && (
          <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => onChange(new Set())}>
            Изчисти
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function UploadGroup({
  title,
  uploads,
  warehouses,
  onToggle,
  onDelete,
}: {
  title: string;
  uploads: InventoryUpload[];
  warehouses: Warehouse[];
  onToggle: (upload: InventoryUpload, enabled: boolean) => void;
  onDelete: (upload: InventoryUpload) => void;
}) {
  if (uploads.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</p>
      <div className="space-y-1">
        {uploads.map((u) => {
          const wh = warehouses.find((w) => w.id === u.warehouse_id);
          const whColor = wh ? warehouseColorByKey(wh.color) ?? warehouseColorFallback(wh.name) : null;
          return (
          <div key={u.id} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
            <Checkbox checked={u.enabled} onCheckedChange={(c) => onToggle(u, !!c)} />
            <span
              className={cn(
                "shrink-0 rounded px-1.5 py-0.5 text-xs font-medium",
                whColor ? cn(whColor.header, whColor.text) : "bg-muted text-muted-foreground"
              )}
            >
              {wh?.name ?? "Без склад"}
            </span>
            <span
              className={
                u.enabled ? "flex-1 truncate" : "flex-1 truncate text-muted-foreground line-through"
              }
            >
              {u.file_name}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(u.created_at)}</span>
            <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={() => onDelete(u)}>
              <Trash2 className="size-3.5 text-destructive" />
            </Button>
          </div>
          );
        })}
      </div>
    </div>
  );
}
