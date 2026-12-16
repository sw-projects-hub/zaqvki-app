"use client";

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ImageOff,
  Lock,
  Menu,
  Minus,
  Pencil,
  PenLine,
  Plus,
  ListOrdered,
  Replace,
  ScrollText,
  Search,
  SplitSquareHorizontal,
  Trash2,
  Truck,
  Unlock,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { productImagePublicUrl } from "@/lib/storage";
import { formatDateTime, formatEur, formatMoney } from "@/lib/format";
import { calculateRequestTotals, SERVICE_FEE_PER_UNIT } from "@/lib/pricing";
import { normalizeSizeLabel, sortBySize } from "@/lib/sizes";
import { ImageCarouselDialog } from "@/components/image-carousel-dialog";
import { CopyableCode } from "@/components/copyable-code";
import { CategoryIcon } from "@/components/category-icon";
import { AddProductDialog } from "./add-product-dialog";
import { AddDummyItemDialog } from "./add-dummy-item-dialog";
import { AddTrackingDialog } from "./add-tracking-dialog";
import { ReplaceDummyDialog } from "./replace-dummy-dialog";
import { ImportItemsDialog } from "./import-items-dialog";
import { VersionHistory } from "./version-history";
import { RequestExportMenu } from "./request-export-menu";
import { RequestLogDialog } from "./request-log-dialog";
import { SupplierStatusButton, SUPPLIER_META } from "./supplier-status-button";
import { ProductEditDialog } from "../../products/product-edit-dialog";
import {
  createNewVersion,
  deleteTracking,
  lockVersion,
  removeItem,
  removeItemGroup,
  removeItems,
  renumberProducts,
  setSupplierStatus,
  splitItemsEvenly,
  toggleItemsNew,
  updateItemsFields,
  updateProductNumber,
  updateVersionMeta,
} from "../actions";
import type {
  ProductCatalogRow,
  RequestItem,
  RequestTracking,
  RequestRow,
  RequestVersion,
  SupplierStatus,
  Warehouse,
} from "@/lib/supabase/types";
import { cn } from "@/lib/utils";
import { warehouseColorByKey, warehouseColorFallback, type WarehouseColor } from "@/lib/warehouse-colors";

interface ItemGroup {
  num: number;
  rows: RequestItem[];
  isNew: boolean;
}

const NO_WAREHOUSE_LABEL = "Без склад";

// Resolves a row's warehouse name live from the current warehouses list (by
// id) so a rename in Settings shows up immediately everywhere, instead of
// being stuck with whatever name was snapshotted onto the row when it was
// added. Falls back to the snapshot for legacy rows with no warehouse_id, or
// if the warehouse was since deleted.
function resolveWarehouseName(item: RequestItem, warehouses: Warehouse[]): string | null {
  const live = item.warehouse_id ? warehouses.find((w) => w.id === item.warehouse_id)?.name : null;
  return live ?? item.warehouse_name;
}

function groupItems(items: RequestItem[], warehouses: Warehouse[]): ItemGroup[] {
  const groups = new Map<number, RequestItem[]>();
  for (const item of items) {
    const arr = groups.get(item.product_number) ?? [];
    arr.push(item);
    groups.set(item.product_number, arr);
  }
  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([num, rows]) => {
      // Sub-group by warehouse identity (id, not the possibly-stale name
      // snapshot) so each warehouse's sizes stay together for display, then
      // order those groups by the live-resolved name.
      const idOrder = Array.from(new Set(rows.map((r) => r.warehouse_id ?? ""))).sort((a, b) => {
        const rowA = rows.find((r) => (r.warehouse_id ?? "") === a)!;
        const rowB = rows.find((r) => (r.warehouse_id ?? "") === b)!;
        return (resolveWarehouseName(rowA, warehouses) ?? "").localeCompare(
          resolveWarehouseName(rowB, warehouses) ?? "",
          "bg"
        );
      });
      const sorted = idOrder.flatMap((whId) =>
        sortBySize(
          rows.filter((r) => (r.warehouse_id ?? "") === whId),
          (r) => r.size
        )
      );
      return { num, rows: sorted, isNew: sorted.some((r) => r.is_new) };
    });
}

export function RequestDetailClient({
  request,
  versions: initialVersions,
  initialItems,
  initialTrackings,
  profilesMap,
  isAdmin,
}: {
  request: RequestRow;
  versions: RequestVersion[];
  initialItems: RequestItem[];
  initialTrackings: RequestTracking[];
  profilesMap: Record<string, string>;
  isAdmin: boolean;
}) {
  const [versions, setVersions] = useState<RequestVersion[]>(initialVersions);
  const sortedVersions = useMemo(
    () => [...versions].sort((a, b) => b.version_number - a.version_number),
    [versions]
  );
  const currentVersion = sortedVersions[0];

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [liveItems, setLiveItems] = useState<RequestItem[]>(initialItems);
  const [viewingVersionId, setViewingVersionId] = useState(currentVersion.id);
  const [historyItems, setHistoryItems] = useState<RequestItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addDummyOpen, setAddDummyOpen] = useState(false);
  const [replacingDummyItem, setReplacingDummyItem] = useState<RequestItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [removingItem, setRemovingItem] = useState<RequestItem | null>(null);
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [carouselOpen, setCarouselOpen] = useState(false);
  const [carouselProduct, setCarouselProduct] = useState<{ id: string; name: string } | null>(null);
  const [carouselGroup, setCarouselGroup] = useState<RequestItem[]>([]);
  const [carouselPaths, setCarouselPaths] = useState<string[] | null>(null);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [pendingQty, setPendingQty] = useState<Record<string, number>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [pendingPrice, setPendingPrice] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<Set<string>>(new Set());
  const [warehouseFilter, setWarehouseFilter] = useState<Set<string>>(new Set());
  const [selectedNumbers, setSelectedNumbers] = useState<Set<number>>(new Set());
  const [supplierFilter, setSupplierFilter] = useState<SupplierStatus | null>(null);
  const [removeRedOpen, setRemoveRedOpen] = useState(false);
  const [renumberOpen, setRenumberOpen] = useState(false);
  const [trackings, setTrackings] = useState<RequestTracking[]>(initialTrackings);
  const [addTrackingOpen, setAddTrackingOpen] = useState(false);
  const [deletingTracking, setDeletingTracking] = useState<RequestTracking | null>(null);
  const lastSelectedIndexRef = useRef<number | null>(null);
  const [removingGroup, setRemovingGroup] = useState<ItemGroup | null>(null);
  const [editingNumberNum, setEditingNumberNum] = useState<number | null>(null);
  const [editingProduct, setEditingProduct] = useState<ProductCatalogRow | null>(null);
  const [productEditOpen, setProductEditOpen] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const showDetails = isAdmin || detailsExpanded;
  const [metaName, setMetaName] = useState(currentVersion.name);
  const [metaBudget, setMetaBudget] = useState(String(currentVersion.budget));
  const [isPending, startTransition] = useTransition();
  const prevCurrentIdRef = useRef(currentVersion.id);

  // Warehouse colors are an admin display preference in Settings, not
  // snapshotted per-item -- fetch once so a later color change is reflected
  // immediately, including on already-placed items.
  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("warehouses")
      .select("*")
      .then(({ data }) => setWarehouses((data as Warehouse[]) ?? []));
  }, []);

  const colorByWarehouseId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof warehouseColorByKey>>();
    for (const w of warehouses) map.set(w.id, warehouseColorByKey(w.color));
    return map;
  }, [warehouses]);

  function resolveWarehouseColor(item: RequestItem) {
    const byId = item.warehouse_id ? colorByWarehouseId.get(item.warehouse_id) : null;
    return byId ?? warehouseColorFallback(item.warehouse_name);
  }

  const resolveItemWarehouseName = useCallback(
    (item: RequestItem) => resolveWarehouseName(item, warehouses),
    [warehouses]
  );

  // Selling price (EUR) is a product attribute, not part of the request-item
  // snapshot -- fetched live by product_id, same reasoning as warehouse
  // name/color above. Keyed on the sorted id set (not the items array
  // itself) so a quantity edit doesn't refire this on every keystroke.
  const [showSalePrices, setShowSalePrices] = useState(false);
  const [salePriceByProductId, setSalePriceByProductId] = useState<Map<string, number>>(new Map());
  const saleProductIdsKey = useMemo(() => {
    const ids = new Set(liveItems.map((i) => i.product_id).filter((id): id is string => !!id));
    return [...ids].sort().join(",");
  }, [liveItems]);

  useEffect(() => {
    if (!saleProductIdsKey) return;
    const supabase = createClient();
    supabase
      .from("products")
      .select("id, sale_price_eur")
      .in("id", saleProductIdsKey.split(","))
      .then(({ data }) => {
        const map = new Map<string, number>();
        for (const p of data ?? []) {
          if (p.sale_price_eur != null) map.set(p.id as string, p.sale_price_eur as number);
        }
        setSalePriceByProductId(map);
      });
  }, [saleProductIdsKey]);

  const resolveSalePrice = useCallback(
    (item: RequestItem) => (item.product_id ? (salePriceByProductId.get(item.product_id) ?? null) : null),
    [salePriceByProductId]
  );

  // Keep versions in sync in real time (with a polling backstop -- some
  // self-hosted Realtime/WAL setups can silently drop the websocket feed).
  useEffect(() => {
    const supabase = createClient();

    const refetch = () => {
      supabase
        .from("request_versions")
        .select("*")
        .eq("request_id", request.id)
        .then(({ data }) => {
          if (data) setVersions(data as RequestVersion[]);
        });
    };

    const channel = supabase
      .channel(`request-versions-${request.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "request_versions", filter: `request_id=eq.${request.id}` },
        (payload) => {
          setVersions((prev) => {
            if (payload.eventType === "DELETE") {
              return prev.filter((v) => v.id !== (payload.old as RequestVersion).id);
            }
            const row = payload.new as RequestVersion;
            const exists = prev.some((v) => v.id === row.id);
            return exists ? prev.map((v) => (v.id === row.id ? row : v)) : [...prev, row];
          });
        }
      )
      .subscribe();

    const interval = setInterval(refetch, 4000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [request.id]);

  // When a new latest version appears, follow it automatically if we were
  // already looking at the previous latest.
  useEffect(() => {
    if (currentVersion.id !== prevCurrentIdRef.current) {
      setViewingVersionId((viewing) =>
        viewing === prevCurrentIdRef.current ? currentVersion.id : viewing
      );
      prevCurrentIdRef.current = currentVersion.id;
    }
  }, [currentVersion.id]);

  // Fetch + subscribe to items for the current (latest) version, with a
  // polling backstop (see comment above).
  useEffect(() => {
    const supabase = createClient();

    const refetch = () => {
      supabase
        .from("request_items")
        .select("*")
        .eq("request_version_id", currentVersion.id)
        .then(({ data }) => {
          if (data) setLiveItems(data as RequestItem[]);
        });
    };

    refetch();

    const channel = supabase
      .channel(`request-items-${currentVersion.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "request_items",
          filter: `request_version_id=eq.${currentVersion.id}`,
        },
        (payload) => {
          setLiveItems((prev) => {
            if (payload.eventType === "DELETE") {
              return prev.filter((i) => i.id !== (payload.old as RequestItem).id);
            }
            const row = payload.new as RequestItem;
            const exists = prev.some((i) => i.id === row.id);
            return exists ? prev.map((i) => (i.id === row.id ? row : i)) : [...prev, row];
          });
        }
      )
      .subscribe();

    const interval = setInterval(refetch, 4000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [currentVersion.id]);

  // Read-only fetch for older versions being viewed.
  useEffect(() => {
    if (viewingVersionId === currentVersion.id) return;
    const supabase = createClient();
    supabase
      .from("request_items")
      .select("*")
      .eq("request_version_id", viewingVersionId)
      .order("product_number", { ascending: true })
      .then(({ data }) => setHistoryItems((data as RequestItem[]) ?? []));
  }, [viewingVersionId, currentVersion.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the edit form in sync when the version changes underneath it
    setMetaName(currentVersion.name);
    setMetaBudget(String(currentVersion.budget));
  }, [currentVersion.name, currentVersion.budget]);

  const viewingVersion = sortedVersions.find((v) => v.id === viewingVersionId) ?? currentVersion;
  const displayedItems = viewingVersionId === currentVersion.id ? liveItems : historyItems;
  const isViewingLatest = viewingVersionId === currentVersion.id;
  const canEdit = isViewingLatest && currentVersion.status === "draft";

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const i of displayedItems) if (i.category_name) set.add(i.category_name);
    return Array.from(set).sort();
  }, [displayedItems]);

  const availableWarehouses = useMemo(() => {
    const set = new Set<string>();
    for (const i of displayedItems) set.add(resolveItemWarehouseName(i) || NO_WAREHOUSE_LABEL);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "bg"));
  }, [displayedItems, resolveItemWarehouseName]);

  // Manual supplier marks (admin-only): ✓ they have it / − different amount
  // / ✗ they don't. Counts are over the whole request, not the filtered view.
  const supplierCounts = useMemo(() => {
    const counts = { ok: 0, diff: 0, none: 0 };
    if (isAdmin) {
      for (const i of displayedItems) if (i.supplier_status) counts[i.supplier_status] += 1;
    }
    return counts;
  }, [isAdmin, displayedItems]);
  const hasSupplierMarks = supplierCounts.ok + supplierCounts.diff + supplierCounts.none > 0;
  const redItems = useMemo(
    () => (isAdmin ? displayedItems.filter((i) => i.supplier_status === "none") : []),
    [isAdmin, displayedItems]
  );
  const activeSupplierFilter = isAdmin ? supplierFilter : null;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return displayedItems.filter((i) => {
      if (activeSupplierFilter && i.supplier_status !== activeSupplierFilter) return false;
      if (categoryFilter.size > 0 && !(i.category_name && categoryFilter.has(i.category_name))) return false;
      if (warehouseFilter.size > 0 && !warehouseFilter.has(resolveItemWarehouseName(i) || NO_WAREHOUSE_LABEL)) return false;
      if (!q) return true;
      return (
        i.product_name.toLowerCase().includes(q) ||
        (i.sku ?? "").toLowerCase().includes(q) ||
        (i.barcode ?? "").toLowerCase().includes(q) ||
        (i.brand ?? "").toLowerCase().includes(q)
      );
    });
  }, [displayedItems, search, categoryFilter, warehouseFilter, resolveItemWarehouseName, activeSupplierFilter]);

  const isFiltered =
    search.trim() !== "" || categoryFilter.size > 0 || warehouseFilter.size > 0 || activeSupplierFilter !== null;

  const { subtotal, fee, total, totalQuantity } = calculateRequestTotals(filteredItems);
  const budget = viewingVersion.budget;
  const percent = budget > 0 ? Math.min(999, Math.round((total / budget) * 100)) : 0;
  const overBudget = budget > 0 && total > budget;
  const groups = useMemo(() => groupItems(filteredItems, warehouses), [filteredItems, warehouses]);

  const saleTotal = useMemo(() => {
    return filteredItems.reduce((sum, i) => {
      const price = i.product_id ? salePriceByProductId.get(i.product_id) : null;
      return price != null ? sum + price * i.quantity : sum;
    }, 0);
  }, [filteredItems, salePriceByProductId]);

  const baseCols = (isAdmin ? 9 : 8) + (showSalePrices ? 2 : 0);
  const labelColSpan = baseCols - 1 + (showDetails ? 1 : 0);
  const totalCols = baseCols + (canEdit ? 1 : 0) + (showDetails ? 1 : 0);

  const exportItems = useMemo(() => {
    if (selectedNumbers.size === 0) return displayedItems;
    return displayedItems.filter((i) => selectedNumbers.has(i.product_number));
  }, [displayedItems, selectedNumbers]);

  function toggleSelectGroup(num: number) {
    setSelectedNumbers((prev) => {
      const next = new Set(prev);
      if (next.has(num)) next.delete(num);
      else next.add(num);
      return next;
    });
  }

  /** Click = toggle one; Shift+click = select the whole visible range since
   * the last clicked row (like file-explorer multi-select). */
  function handleSelectClick(e: React.MouseEvent, groupIndex: number, num: number) {
    e.preventDefault();
    if (e.shiftKey && lastSelectedIndexRef.current !== null) {
      const [from, to] = [lastSelectedIndexRef.current, groupIndex].sort((a, b) => a - b);
      const rangeNums = groups.slice(from, to + 1).map((g) => g.num);
      setSelectedNumbers((prev) => {
        const next = new Set(prev);
        for (const n of rangeNums) next.add(n);
        return next;
      });
    } else {
      toggleSelectGroup(num);
    }
    lastSelectedIndexRef.current = groupIndex;
  }

  function selectAllVisible() {
    setSelectedNumbers(new Set(groups.map((g) => g.num)));
  }

  /** +/- stepper: adjusts a local pending quantity only -- nothing is saved
   * until the row's group "Запази" button is pressed. Used everywhere
   * (mobile, desktop, admin and non-admin). */
  function adjustPendingQty(item: RequestItem, delta: number) {
    setQtyDrafts((d) => {
      if (!(item.id in d)) return d;
      const next = { ...d };
      delete next[item.id];
      return next;
    });
    setPendingQty((prev) => {
      const current = prev[item.id] ?? item.quantity;
      const next = Math.max(1, current + delta);
      if (next === item.quantity) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
  }

  /** Commits the typed quantity text (on blur/Enter) -- the field itself
   * stays a free draft string while typing so digits (incl. the leading "1")
   * can be deleted freely without snapping back mid-edit. */
  function commitPendingQtyText(item: RequestItem, raw: string) {
    setQtyDrafts((d) => {
      const next = { ...d };
      delete next[item.id];
      return next;
    });
    const next = Math.max(1, parseInt(raw, 10) || item.quantity);
    setPendingQty((prev) => {
      if (next === item.quantity) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
  }

  /** Same as adjustPendingQty but for the purchase price (admin only). */
  function adjustPendingPrice(item: RequestItem, delta: number) {
    setPriceDrafts((d) => {
      if (!(item.id in d)) return d;
      const next = { ...d };
      delete next[item.id];
      return next;
    });
    setPendingPrice((prev) => {
      const current = prev[item.id] ?? item.unit_price;
      const next = Math.max(0, Math.round((current + delta) * 100) / 100);
      if (next === item.unit_price) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
  }

  /** Same as commitPendingQtyText but for the purchase price. */
  function commitPendingPriceText(item: RequestItem, raw: string) {
    setPriceDrafts((d) => {
      const next = { ...d };
      delete next[item.id];
      return next;
    });
    const next = Math.max(0, Number(raw) || 0);
    setPendingPrice((prev) => {
      if (next === item.unit_price) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
  }

  /** Persists every pending quantity/price change for a product's rows in
   * one batched call, then clears the pending state for just those rows. */
  function saveGroupPending(rows: RequestItem[]) {
    const qtyUpdates = rows
      .map((item) => ({ item, qty: pendingQty[item.id] }))
      .filter((u): u is { item: RequestItem; qty: number } => u.qty !== undefined && u.qty !== u.item.quantity);
    const priceUpdates = rows
      .map((item) => ({ item, price: pendingPrice[item.id] }))
      .filter(
        (u): u is { item: RequestItem; price: number } => u.price !== undefined && u.price !== u.item.unit_price
      );
    if (qtyUpdates.length === 0 && priceUpdates.length === 0) return;

    setPendingQty((prev) => {
      const next = { ...prev };
      for (const u of qtyUpdates) delete next[u.item.id];
      return next;
    });
    setPendingPrice((prev) => {
      const next = { ...prev };
      for (const u of priceUpdates) delete next[u.item.id];
      return next;
    });
    setLiveItems((prev) =>
      prev.map((i) => {
        const q = qtyUpdates.find((u) => u.item.id === i.id);
        const p = priceUpdates.find((u) => u.item.id === i.id);
        if (!q && !p) return i;
        return { ...i, ...(q ? { quantity: q.qty } : {}), ...(p ? { unit_price: p.price } : {}) };
      })
    );

    const byId = new Map<string, { id: string; quantity?: number; unit_price?: number }>();
    for (const u of qtyUpdates) byId.set(u.item.id, { ...byId.get(u.item.id), id: u.item.id, quantity: u.qty });
    for (const u of priceUpdates) byId.set(u.item.id, { ...byId.get(u.item.id), id: u.item.id, unit_price: u.price });

    startTransition(async () => {
      const result = await updateItemsFields(Array.from(byId.values()), request.id);
      if (result.error) toast.error(result.error);
    });
  }

  /** Manually reassigns a product's number -- moves every row sharing its
   * current number (all sizes/warehouses) to the typed one. Doesn't touch
   * any other product's number (no renumbering pass), matching the "gaps
   * stay gaps" behavior mergeItemsIntoVersion already relies on. */
  function commitProductNumber(rows: RequestItem[], raw: string) {
    setEditingNumberNum(null);
    const trimmed = raw.trim();
    const currentNumber = rows[0]?.product_number;
    if (!trimmed || currentNumber === undefined) return;
    const next = Number(trimmed);
    if (!Number.isInteger(next) || next <= 0) {
      toast.error("Номерът трябва да е положително цяло число.");
      return;
    }
    if (next === currentNumber) return;

    const ids = rows.map((r) => r.id);
    setLiveItems((prev) => prev.map((i) => (ids.includes(i.id) ? { ...i, product_number: next } : i)));

    startTransition(async () => {
      const result = await updateProductNumber(ids, currentVersion.id, request.id, next);
      if (result.error) {
        toast.error(result.error);
        setLiveItems((prev) =>
          prev.map((i) => (ids.includes(i.id) ? { ...i, product_number: currentNumber } : i))
        );
      }
    });
  }

  function confirmRemove() {
    if (!removingItem) return;
    const item = removingItem;
    setRemovingItem(null);
    startTransition(async () => {
      const result = await removeItem(item.id, request.id);
      if (result.error) toast.error(result.error);
    });
  }

  function confirmRemoveGroup() {
    if (!removingGroup) return;
    const group = removingGroup;
    setRemovingGroup(null);
    setSelectedNumbers((prev) => {
      if (!prev.has(group.num)) return prev;
      const next = new Set(prev);
      next.delete(group.num);
      return next;
    });
    startTransition(async () => {
      const result = await removeItemGroup(group.num, currentVersion.id, request.id);
      if (result.error) toast.error(result.error);
    });
  }

  // Marks lines with the supplier status right away (optimistic), then saves.
  const handleSupplierChange = useCallback(
    (item: RequestItem, status: SupplierStatus | null, qty: number | null) => {
      const qtyValue = status === "diff" ? qty : null;
      setLiveItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, supplier_status: status, supplier_qty: qtyValue } : i))
      );
      startTransition(async () => {
        const result = await setSupplierStatus([item.id], request.id, status, qtyValue);
        if (result.error) toast.error(result.error);
      });
    },
    [request.id]
  );

  // Same mark for every line of the ticked products.
  function bulkSupplierStatus(status: SupplierStatus | null) {
    const ids = displayedItems.filter((i) => selectedNumbers.has(i.product_number)).map((i) => i.id);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setLiveItems((prev) =>
      prev.map((i) => (idSet.has(i.id) ? { ...i, supplier_status: status, supplier_qty: null } : i))
    );
    startTransition(async () => {
      const result = await setSupplierStatus(ids, request.id, status);
      if (result.error) toast.error(result.error);
      else toast.success(`Отбелязани ${ids.length} реда.`);
    });
  }

  function confirmRemoveRed() {
    const ids = redItems.map((i) => i.id);
    setRemoveRedOpen(false);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    startTransition(async () => {
      const result = await removeItems(ids, currentVersion.id, request.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        setLiveItems((prev) => prev.filter((i) => !idSet.has(i.id)));
        setSupplierFilter((f) => (f === "none" ? null : f));
        toast.success(`Изтрити ${ids.length} реда, които съплаерът няма.`);
      }
    });
  }

  // Old product number -> new number (1..N, same order) for "Преномериране".
  const renumberPlan = useMemo(() => {
    const numbers = Array.from(new Set(liveItems.map((i) => i.product_number))).sort((a, b) => a - b);
    const map = new Map<number, number>();
    numbers.forEach((n, idx) => map.set(n, idx + 1));
    const changes = numbers.filter((n) => map.get(n) !== n).map((n) => ({ from: n, to: map.get(n)! }));
    return { map, changes, total: numbers.length };
  }, [liveItems]);

  function confirmRenumber() {
    setRenumberOpen(false);
    if (renumberPlan.changes.length === 0) return;
    startTransition(async () => {
      const result = await renumberProducts(currentVersion.id, request.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        if (result.items) setLiveItems(result.items);
        setSelectedNumbers(new Set());
        toast.success(`Продуктите са преномерирани от 1 до ${renumberPlan.total}.`);
      }
    });
  }

  function openProductEdit(item: RequestItem) {
    if (!item.product_id) return;
    const supabase = createClient();
    supabase
      .from("product_catalog")
      .select("*")
      .eq("product_id", item.product_id)
      .single()
      .then(({ data }) => {
        if (data) {
          setEditingProduct(data as ProductCatalogRow);
          setProductEditOpen(true);
        }
      });
  }

  function handleToggleNew(rows: RequestItem[], value: boolean) {
    const ids = new Set(rows.map((r) => r.id));
    setLiveItems((prev) => prev.map((i) => (ids.has(i.id) ? { ...i, is_new: value } : i)));
    startTransition(async () => {
      const result = await toggleItemsNew(Array.from(ids), request.id, value);
      if (result.error) toast.error(result.error);
    });
  }

  function openCarousel(rows: RequestItem[]) {
    const first = rows[0];
    if (!first.product_id) return;
    setCarouselProduct({ id: first.product_id, name: first.product_name });
    setCarouselGroup(rows);
    setCarouselOpen(true);
    setCarouselPaths(null);
    const supabase = createClient();
    supabase
      .from("product_images")
      .select("storage_path")
      .eq("product_id", first.product_id)
      .order("sort_order", { ascending: true })
      .then(({ data }) => {
        setCarouselPaths((data ?? []).map((d) => d.storage_path as string));
      });
  }

  function saveMeta() {
    startTransition(async () => {
      const result = await updateVersionMeta(currentVersion.id, {
        name: metaName,
        budget: Number(metaBudget) || 0,
      });
      if (result.error) {
        toast.error(result.error);
      } else {
        setEditMetaOpen(false);
      }
    });
  }

  function doLock() {
    startTransition(async () => {
      const result = await lockVersion(currentVersion.id, request.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Заявката е заключена.");
        setLockOpen(false);
      }
    });
  }

  function doNewVersion() {
    startTransition(async () => {
      const result = await createNewVersion(request.id);
      if (result.error) {
        toast.error(result.error);
      } else if (result.id) {
        toast.success("Създадена е нова редактируема версия.");
        setViewingVersionId(result.id);
      }
    });
  }

  function handleSplitEvenly(favorWarehouseId: string | null) {
    const productNumbers = selectedNumbers.size > 0 ? Array.from(selectedNumbers) : null;
    startTransition(async () => {
      const result = await splitItemsEvenly(currentVersion.id, request.id, productNumbers, favorWarehouseId);
      if (result.error) toast.error(result.error);
      else toast.success("Бройките са разделени по складове.");
    });
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="sticky top-14 z-20 -mx-3 space-y-3 border-b bg-background/95 px-3 pb-3 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/85 md:-mx-6 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="flex items-center gap-2 text-left"
                onClick={() => setDetailsExpanded((v) => !v)}
              >
                <h1 className="text-xl font-semibold">
                  №{request.request_number} · {viewingVersion.name}
                </h1>
                <Badge variant={viewingVersion.status === "locked" ? "secondary" : "outline"}>
                  {viewingVersion.status === "locked" ? "Заключена" : "Чернова"}
                </Badge>
                {!isAdmin &&
                  (detailsExpanded ? (
                    <ChevronDown className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 text-muted-foreground" />
                  ))}
              </button>
              {canEdit && isAdmin && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  title="Бюджет / Име"
                  aria-label="Промени бюджет и име"
                  onClick={() => setEditMetaOpen(true)}
                >
                  <Pencil className="size-4" />
                </Button>
              )}
              {canEdit && showDetails && (
                <Button
                  className="bg-black text-white hover:bg-black/80 dark:bg-white dark:text-black dark:hover:bg-white/80"
                  onClick={() => setLockOpen(true)}
                >
                  <Lock className="size-4" />
                  Заключи
                </Button>
              )}
            </div>
            {showDetails && (
              <p className="text-sm text-muted-foreground">
                Версия {viewingVersion.version_number} от {sortedVersions.length} · Редактирано от{" "}
                {profilesMap[currentVersion.last_edited_by ?? ""] ?? "—"} ·{" "}
                {formatDateTime(currentVersion.last_edited_at)}
              </p>
            )}
            {viewingVersion.status === "locked" && viewingVersion.locked_at && (
              <p className="text-sm font-medium">
                Заключена от {profilesMap[viewingVersion.locked_by ?? ""] ?? "—"} ·{" "}
                {formatDateTime(viewingVersion.locked_at)}
              </p>
            )}
            {trackings.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Truck className="size-4 text-muted-foreground" aria-label="Тракинг" />
                {trackings.map((t) => {
                  const wh = warehouses.find((w) => w.id === t.warehouse_id);
                  const color = wh ? warehouseColorByKey(wh.color) : warehouseColorFallback(null);
                  return (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1.5 rounded-md border bg-background py-0.5 pl-2 pr-1 text-xs"
                    >
                      <span className={cn("size-2 rounded-full", color?.dot ?? "bg-muted-foreground")} />
                      <span className="text-muted-foreground">{wh?.name ?? "Склад"}</span>
                      <CopyableCode label="Тракинг" value={t.tracking_number} />
                      <span className="text-muted-foreground" title="Брой пакети">
                        · {t.packages} {t.packages === 1 ? "пакет" : "пакета"}
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          title="Изтрий тракинга"
                          aria-label="Изтрий тракинга"
                          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                          onClick={() => setDeletingTracking(t)}
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showDetails && sortedVersions.length > 1 && (
              <Select value={viewingVersionId} onValueChange={setViewingVersionId}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortedVersions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      Версия {v.version_number} {v.id === currentVersion.id ? "(текуща)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {showDetails && (
              <RequestExportMenu
                request={request}
                version={viewingVersion}
                items={exportItems}
                isAdmin={isAdmin}
              />
            )}
            {isAdmin && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" title="Още действия" aria-label="Още действия">
                    <Menu className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={() => setLogOpen(true)}>
                    <ScrollText className="size-4" />
                    Лог на заявката
                  </DropdownMenuItem>
                  {canEdit && (
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      <Upload className="size-4" />
                      Импорт
                    </DropdownMenuItem>
                  )}
                  {canEdit && (
                    <DropdownMenuItem onSelect={() => setRenumberOpen(true)}>
                      <ListOrdered className="size-4" />
                      Преномериране
                    </DropdownMenuItem>
                  )}
                  {canEdit && warehouses.length >= 2 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <SplitSquareHorizontal className="size-4" />
                        Раздели поравно
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="w-60">
                        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                          {selectedNumbers.size > 0
                            ? `Само за маркираните (${selectedNumbers.size})`
                            : "За всички продукти в заявката"}
                        </DropdownMenuLabel>
                        {warehouses.map((wh) => (
                          <DropdownMenuItem key={wh.id} onSelect={() => handleSplitEvenly(wh.id)}>
                            В полза на {wh.name}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {isAdmin && (
              <Button variant="outline" onClick={() => setAddTrackingOpen(true)}>
                <Truck className="size-4" />
                Добави тракинг
              </Button>
            )}
            {isViewingLatest && currentVersion.status === "locked" && (
              <Button onClick={doNewVersion} disabled={isPending}>
                <Unlock className="size-4" />
                Редактиране (нова версия)
              </Button>
            )}
            {canEdit && isAdmin && (
              <Button variant="outline" onClick={() => setAddDummyOpen(true)}>
                <Plus className="size-4" />
                Dummy продукт
              </Button>
            )}
            {canEdit && isAdmin && (
              <Button
                className="bg-blue-600 text-white hover:bg-blue-700"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="size-4" />
                Добави продукт
              </Button>
            )}
          </div>
        </div>

        {displayedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Търси по име, SKU, barcode, бранд..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {availableCategories.length > 0 && (
              <RequestMultiSelect
                withIcons
                allLabel="Всички категории"
                countLabel={(n) => `Категории (${n})`}
                options={availableCategories}
                selected={categoryFilter}
                onChange={setCategoryFilter}
              />
            )}
            {availableWarehouses.length > 1 && (
              <RequestMultiSelect
                allLabel="Всички складове"
                countLabel={(n) => `Складове (${n})`}
                options={availableWarehouses}
                selected={warehouseFilter}
                onChange={setWarehouseFilter}
              />
            )}
            <div className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
              <Switch checked={showSalePrices} onCheckedChange={setShowSalePrices} id="show-sale-prices" />
              <Label htmlFor="show-sale-prices" className="cursor-pointer font-normal">
                Продажни цени
              </Label>
            </div>
            {hasSupplierMarks && (
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                {(["ok", "diff", "none"] as const).map((state) => {
                  const { Icon, color, title } = SUPPLIER_META[state];
                  const active = supplierFilter === state;
                  return (
                    <button
                      key={state}
                      type="button"
                      title={`${title} — цъкни за филтър`}
                      onClick={() => setSupplierFilter(active ? null : state)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 font-medium hover:bg-muted",
                        active && "bg-muted ring-2 ring-foreground/30"
                      )}
                    >
                      <Icon className={cn("size-4", color)} />
                      {supplierCounts[state]}
                    </button>
                  );
                })}
                {canEdit && redItems.length > 0 && (
                  <Button
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setRemoveRedOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Изтрий червените ({redItems.length})
                  </Button>
                )}
              </div>
            )}
            {showDetails && groups.length > 0 && (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1.5 text-sm">
                {selectedNumbers.size > 0 && <span>{selectedNumbers.size} маркирани</span>}
                <Button variant="ghost" size="sm" className="h-6 px-2" onClick={selectAllVisible}>
                  Маркирай всички
                </Button>
                {selectedNumbers.size > 0 && (
                  <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setSelectedNumbers(new Set())}>
                    Изчисти
                  </Button>
                )}
                {isAdmin && canEdit && selectedNumbers.size > 0 && (
                  <div className="flex items-center gap-0.5 border-l pl-2" title="Отбележи всички редове на маркираните продукти">
                    <span className="mr-1 text-xs text-muted-foreground">Съплаер:</span>
                    {(["ok", "diff", "none"] as const).map((state) => {
                      const { Icon, color, title } = SUPPLIER_META[state];
                      return (
                        <button
                          key={state}
                          type="button"
                          title={`Отбележи маркираните: ${title}`}
                          onClick={() => bulkSupplierStatus(state)}
                          className={cn("rounded-full p-0.5 hover:bg-muted", color)}
                        >
                          <Icon className="size-5" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {!isViewingLatest && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Преглеждате версия {viewingVersion.version_number} само за четене. Текущата версия е{" "}
          {currentVersion.version_number}.
        </div>
      )}

      {/* Budget bar */}
      <div className="rounded-lg border p-4">
        <div className="mb-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          {showDetails && (
            <div>
              <p className="text-muted-foreground">Бюджет</p>
              <p className="font-medium">{formatMoney(budget)}</p>
            </div>
          )}
          {showDetails && (
            <div>
              <p className="text-muted-foreground">Стойност (без такса)</p>
              <p className="font-medium">{formatMoney(subtotal)}</p>
            </div>
          )}
          {showDetails && (
            <div>
              <p className="text-muted-foreground">
                Такса (${SERVICE_FEE_PER_UNIT.toFixed(2)} × {totalQuantity} бр.)
              </p>
              <p className="font-medium">{formatMoney(fee)}</p>
            </div>
          )}
          {showDetails && (
            <div>
              <p className="text-muted-foreground">Обща стойност (с такса)</p>
              <p className={`font-medium ${overBudget ? "text-destructive" : ""}`}>{formatMoney(total)}</p>
            </div>
          )}
          <div>
            <p className="text-muted-foreground">Остатък</p>
            <p className={`font-medium ${overBudget ? "text-destructive" : ""}`}>
              {formatMoney(budget - total)}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Използван бюджет</p>
            <p className="font-medium">{percent}%</p>
          </div>
          {showSalePrices && (
            <div>
              <p className="text-muted-foreground">Обща продажна стойност</p>
              <p className="font-medium">{formatEur(saleTotal)}</p>
            </div>
          )}
        </div>
        <Progress value={Math.min(100, percent)} className={overBudget ? "[&>div]:bg-destructive" : ""} />
        {overBudget && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-destructive">
            <AlertTriangle className="size-4" />
            Стойността на заявката (с таксата) надвишава бюджета.
          </p>
        )}
      </div>

      {/* Items -- mobile cards (photo + quantity emphasized, everything fits vertically) */}
      <div className="space-y-2 sm:hidden">
        {groups.map((group, groupIdx) => (
          <MobileProductCard
            key={group.num}
            group={group}
            groupIdx={groupIdx}
            isAdmin={isAdmin}
            canEdit={canEdit}
            showDetails={showDetails}
            selectedNumbers={selectedNumbers}
            pendingQty={pendingQty}
            pendingPrice={pendingPrice}
            qtyDrafts={qtyDrafts}
            priceDrafts={priceDrafts}
            onOpenCarousel={openCarousel}
            onToggleSelect={handleSelectClick}
            onToggleNew={handleToggleNew}
            onEditProduct={openProductEdit}
            onReplaceDummy={setReplacingDummyItem}
            onRemoveGroup={setRemovingGroup}
            onRemoveItem={setRemovingItem}
            onAdjustQty={adjustPendingQty}
            onCommitQtyText={commitPendingQtyText}
            onQtyDraftChange={(itemId, raw) => setQtyDrafts((d) => ({ ...d, [itemId]: raw }))}
            onAdjustPrice={adjustPendingPrice}
            onCommitPriceText={commitPendingPriceText}
            onPriceDraftChange={(itemId, raw) => setPriceDrafts((d) => ({ ...d, [itemId]: raw }))}
            onSaveGroup={saveGroupPending}
            isSaving={isPending}
            resolveWarehouseColor={resolveWarehouseColor}
            resolveWarehouseName={resolveItemWarehouseName}
            resolveSalePrice={resolveSalePrice}
            onSupplierChange={handleSupplierChange}
            showSalePrices={showSalePrices}
            editingNumberNum={editingNumberNum}
            onStartEditNumber={setEditingNumberNum}
            onCommitEditNumber={commitProductNumber}
          />
        ))}
        {groups.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {isFiltered ? "Няма продукти, отговарящи на филтъра." : "Няма добавени продукти."}
          </p>
        )}
        {groups.length > 0 && (
          <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Обща стойност (продукти)</span>
              <span>{formatMoney(subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>
                Такса (${SERVICE_FEE_PER_UNIT.toFixed(2)} × {totalQuantity} бр.)
              </span>
              <span>{formatMoney(fee)}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Обща стойност с такса</span>
              <span>{formatMoney(total)}</span>
            </div>
            {showSalePrices && (
              <div className="flex justify-between font-medium">
                <span>Обща продажна стойност</span>
                <span>{formatEur(saleTotal)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Items -- desktop table (memoized: doesn't depend on the mobile
          stepper's pendingQty, so it must not re-render on every mobile
          +/- click -- that was the main source of the reported click lag) */}
      <DesktopItemsTable
        showDetails={showDetails}
        groups={groups}
        selectedNumbers={selectedNumbers}
        setSelectedNumbers={setSelectedNumbers}
        selectAllVisible={selectAllVisible}
        isAdmin={isAdmin}
        canEdit={canEdit}
        handleSelectClick={handleSelectClick}
        openCarousel={openCarousel}
        handleToggleNew={handleToggleNew}
        openProductEdit={openProductEdit}
        onReplaceDummy={setReplacingDummyItem}
        setRemovingGroup={setRemovingGroup}
        setRemovingItem={setRemovingItem}
        pendingQty={pendingQty}
        pendingPrice={pendingPrice}
        qtyDrafts={qtyDrafts}
        priceDrafts={priceDrafts}
        onAdjustQty={adjustPendingQty}
        onCommitQtyText={commitPendingQtyText}
        onQtyDraftChange={(itemId, raw) => setQtyDrafts((d) => ({ ...d, [itemId]: raw }))}
        onAdjustPrice={adjustPendingPrice}
        onCommitPriceText={commitPendingPriceText}
        onPriceDraftChange={(itemId, raw) => setPriceDrafts((d) => ({ ...d, [itemId]: raw }))}
        onSaveGroup={saveGroupPending}
        isSaving={isPending}
        resolveWarehouseColor={resolveWarehouseColor}
        resolveWarehouseName={resolveItemWarehouseName}
        resolveSalePrice={resolveSalePrice}
        onSupplierChange={handleSupplierChange}
        showSalePrices={showSalePrices}
        saleTotal={saleTotal}
        editingNumberNum={editingNumberNum}
        onStartEditNumber={setEditingNumberNum}
        onCommitEditNumber={commitProductNumber}
        totalCols={totalCols}
        isFiltered={isFiltered}
        labelColSpan={labelColSpan}
        subtotal={subtotal}
        fee={fee}
        total={total}
        totalQuantity={totalQuantity}
      />

      <div>
        <Button variant="link" className="px-0" onClick={() => setShowHistory((s) => !s)}>
          {showHistory ? "Скрий историята на версиите" : "Виж историята на версиите"}
        </Button>
        {showHistory && <VersionHistory versions={sortedVersions} profilesMap={profilesMap} />}
      </div>

      {canEdit && (
        <AddProductDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          requestId={request.id}
          versionId={currentVersion.id}
        />
      )}

      <AlertDialog open={renumberOpen} onOpenChange={setRenumberOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Преномериране на продуктите</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {renumberPlan.changes.length === 0 ? (
                  <p>Номерата вече са подред (1–{renumberPlan.total}). Няма какво да се променя.</p>
                ) : (
                  <>
                    <p>
                      Продуктите ще бъдат номерирани подред от 1 до {renumberPlan.total}, в сегашния им
                      ред. Всички редове (размери, складове) на един продукт получават един и същ нов номер.
                    </p>
                    <p className="font-medium text-foreground">
                      Пример:{" "}
                      {renumberPlan.changes
                        .slice(0, 6)
                        .map((c) => `${c.from} → ${c.to}`)
                        .join(", ")}
                      {renumberPlan.changes.length > 6 ? ", …" : ""}
                    </p>
                    <p>Старите номера не могат да се върнат автоматично.</p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            {renumberPlan.changes.length > 0 && (
              <AlertDialogAction onClick={confirmRenumber}>Да, преномерирай</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isAdmin && (
        <AddTrackingDialog
          open={addTrackingOpen}
          onOpenChange={setAddTrackingOpen}
          requestId={request.id}
          warehouses={warehouses}
          onAdded={(added) => setTrackings((prev) => [...prev, ...added])}
        />
      )}

      <AlertDialog open={deletingTracking !== null} onOpenChange={(o) => !o && setDeletingTracking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Изтриване на тракинг</AlertDialogTitle>
            <AlertDialogDescription>
              Тракинг {deletingTracking?.tracking_number} ще бъде премахнат от заявката.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const t = deletingTracking;
                if (!t) return;
                const whName = warehouses.find((w) => w.id === t.warehouse_id)?.name ?? "";
                setDeletingTracking(null);
                startTransition(async () => {
                  const result = await deleteTracking(t.id, request.id, `${whName}: ${t.tracking_number} (пакети: ${t.packages})`);
                  if (result.error) toast.error(result.error);
                  else setTrackings((prev) => prev.filter((x) => x.id !== t.id));
                });
              }}
            >
              Изтрий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {canEdit && (
        <AddDummyItemDialog
          open={addDummyOpen}
          onOpenChange={setAddDummyOpen}
          requestId={request.id}
          versionId={currentVersion.id}
          warehouses={warehouses}
        />
      )}

      {canEdit && (
        <ReplaceDummyDialog
          open={replacingDummyItem !== null}
          onOpenChange={(o) => !o && setReplacingDummyItem(null)}
          item={replacingDummyItem}
          requestId={request.id}
        />
      )}

      {canEdit && (
        <ImportItemsDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          requestId={request.id}
          versionId={currentVersion.id}
        />
      )}

      <ImageCarouselDialog
        open={carouselOpen}
        onOpenChange={setCarouselOpen}
        storagePaths={carouselPaths ?? []}
        title={carouselProduct?.name ?? ""}
        info={
          carouselGroup.length > 0 && (
            <div className="space-y-2">
              <Badge variant="secondary">№{carouselGroup[0].product_number}</Badge>
              <div className="space-y-1.5 text-sm">
                {carouselGroup.map((row) => (
                  <div key={row.id} className="rounded-md border p-2">
                    <p className="font-medium">
                      {row.size ? `${normalizeSizeLabel(row.size)} - ` : ""}
                      {row.quantity} бр.
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {row.sku && <CopyableCode label="SKU" value={row.sku} />}
                      {row.barcode && <CopyableCode label="Barcode" value={row.barcode} />}
                      {!row.sku && !row.barcode && <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        }
      />

      <Dialog open={editMetaOpen} onOpenChange={setEditMetaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Редакция на заявката</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Име</Label>
              <Input value={metaName} onChange={(e) => setMetaName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Бюджет</Label>
              <Input
                type="number"
                step="0.01"
                value={metaBudget}
                onChange={(e) => setMetaBudget(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditMetaOpen(false)}>
              Отказ
            </Button>
            <Button onClick={saveMeta} disabled={isPending}>
              Запази
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={lockOpen} onOpenChange={setLockOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Заключване на заявката</AlertDialogTitle>
            <AlertDialogDescription>
              След заключване версията няма да може да се променя директно. За промени ще се
              създава нова версия.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={doLock} disabled={isPending}>
              Заключи
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removingItem} onOpenChange={(o) => !o && setRemovingItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Премахване на продукт</AlertDialogTitle>
            <AlertDialogDescription>
              Сигурни ли сте, че искате да премахнете „{removingItem?.product_name}
              {removingItem?.size ? ` (${normalizeSizeLabel(removingItem.size)})` : ""}“ от заявката?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemove} disabled={isPending}>
              Изтрий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removingGroup} onOpenChange={(o) => !o && setRemovingGroup(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Премахване на целия продукт</AlertDialogTitle>
            <AlertDialogDescription>
              Сигурни ли сте, че искате да премахнете „{removingGroup?.rows[0]?.product_name}“ и всичките му
              {" "}
              {removingGroup?.rows.length} разновидности от заявката?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemoveGroup} disabled={isPending}>
              Изтрий всичко
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={removeRedOpen} onOpenChange={setRemoveRedOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Изтриване на липсващите при съплаера</AlertDialogTitle>
            <AlertDialogDescription>
              Ще бъдат изтрити {redItems.length} реда ({redItems.reduce((sum, i) => sum + i.quantity, 0)} бр.),
              отбелязани с червен ✗ (съплаерът ги няма). Действието не може да се върне.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2 text-sm">
            {redItems.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  №{i.product_number} {i.product_name}
                  {i.size ? ` (${normalizeSizeLabel(i.size)})` : ""}
                  {resolveItemWarehouseName(i) ? ` · ${resolveItemWarehouseName(i)}` : ""}
                </span>
                <span className="shrink-0 font-medium">{i.quantity} бр.</span>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemoveRed} disabled={isPending}>
              Да, изтрий {redItems.length} реда
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isAdmin && (
        <ProductEditDialog
          open={productEditOpen}
          onOpenChange={setProductEditOpen}
          product={editingProduct}
          onSaved={() => {}}
        />
      )}

      {isAdmin && (
        <RequestLogDialog
          open={logOpen}
          onOpenChange={setLogOpen}
          requestId={request.id}
          versionIds={sortedVersions.map((v) => v.id)}
          profilesMap={profilesMap}
        />
      )}
    </div>
  );
}

type PendingRecord = Record<string, number>;
type DraftRecord = Record<string, string>;

interface EditingCallbacks {
  pendingQty: PendingRecord;
  pendingPrice: PendingRecord;
  qtyDrafts: DraftRecord;
  priceDrafts: DraftRecord;
  onAdjustQty: (item: RequestItem, delta: number) => void;
  onCommitQtyText: (item: RequestItem, raw: string) => void;
  onQtyDraftChange: (itemId: string, raw: string) => void;
  onAdjustPrice: (item: RequestItem, delta: number) => void;
  onCommitPriceText: (item: RequestItem, raw: string) => void;
  onPriceDraftChange: (itemId: string, raw: string) => void;
  onSaveGroup: (rows: RequestItem[]) => void;
  isSaving: boolean;
  resolveWarehouseColor: (item: RequestItem) => WarehouseColor | null;
  resolveWarehouseName: (item: RequestItem) => string | null;
  resolveSalePrice: (item: RequestItem) => number | null;
  onSupplierChange: (item: RequestItem, status: SupplierStatus | null, qty: number | null) => void;
}

function pendingColor(current: number, committed: number): string {
  return current > committed ? "text-green-600 dark:text-green-500" : "text-red-600 dark:text-red-500";
}

/** A +/- stepper with a directly-editable number field, used for both
 * quantity and price everywhere (mobile, desktop, admin and non-admin). */
function NumberStepper({
  committed,
  pending,
  draft,
  size,
  step,
  min,
  prefix,
  className,
  onAdjust,
  onCommitText,
  onDraftChange,
}: {
  committed: number;
  pending: number | undefined;
  draft: string | undefined;
  size: "sm" | "lg";
  step?: string;
  min: number;
  prefix?: string;
  className?: string;
  onAdjust: (delta: number) => void;
  onCommitText: (raw: string) => void;
  onDraftChange: (raw: string) => void;
}) {
  const hasPending = pending !== undefined && pending !== committed;
  const btnSize = size === "lg" ? "size-11" : "size-8";
  const iconSize = size === "lg" ? "size-5" : "size-4";
  const inputSize =
    size === "lg"
      ? prefix
        ? "h-11 w-20 text-2xl"
        : "h-11 w-16 text-2xl"
      : prefix
        ? "h-8 w-16 text-sm"
        : "h-8 w-14 text-sm";
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon" className={btnSize} onClick={() => onAdjust(-1)}>
        <Minus className={iconSize} />
      </Button>
      <div className="relative">
        {prefix && (
          <span
            className={cn(
              "pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 font-bold text-muted-foreground",
              size === "lg" ? "text-2xl" : "text-sm"
            )}
          >
            {prefix}
          </span>
        )}
        <Input
          type="number"
          min={min}
          step={step}
          className={cn(
            inputSize,
            "border-0 bg-transparent font-bold shadow-none focus-visible:ring-1 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            prefix ? "pl-5 text-left" : "text-center",
            hasPending && pendingColor(pending, committed),
            className
          )}
          value={draft ?? String(pending ?? committed)}
          onChange={(e) => onDraftChange(e.target.value)}
          onBlur={(e) => onCommitText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </div>
      <Button type="button" variant="outline" size="icon" className={btnSize} onClick={() => onAdjust(1)}>
        <Plus className={iconSize} />
      </Button>
    </div>
  );
}

interface DesktopItemsTableProps extends EditingCallbacks {
  showDetails: boolean;
  groups: ItemGroup[];
  selectedNumbers: Set<number>;
  setSelectedNumbers: (next: Set<number>) => void;
  selectAllVisible: () => void;
  isAdmin: boolean;
  canEdit: boolean;
  handleSelectClick: (e: React.MouseEvent, groupIndex: number, num: number) => void;
  openCarousel: (rows: RequestItem[]) => void;
  handleToggleNew: (rows: RequestItem[], value: boolean) => void;
  openProductEdit: (item: RequestItem) => void;
  onReplaceDummy: (item: RequestItem) => void;
  setRemovingGroup: (group: ItemGroup) => void;
  setRemovingItem: (item: RequestItem) => void;
  totalCols: number;
  isFiltered: boolean;
  labelColSpan: number;
  subtotal: number;
  fee: number;
  total: number;
  totalQuantity: number;
  showSalePrices: boolean;
  saleTotal: number;
  editingNumberNum: number | null;
  onStartEditNumber: (num: number | null) => void;
  onCommitEditNumber: (rows: RequestItem[], raw: string) => void;
}

const DesktopItemsTable = memo(function DesktopItemsTable({
  showDetails,
  groups,
  selectedNumbers,
  setSelectedNumbers,
  selectAllVisible,
  isAdmin,
  canEdit,
  handleSelectClick,
  openCarousel,
  handleToggleNew,
  openProductEdit,
  setRemovingGroup,
  setRemovingItem,
  totalCols,
  isFiltered,
  labelColSpan,
  subtotal,
  fee,
  total,
  totalQuantity,
  showSalePrices,
  saleTotal,
  editingNumberNum,
  ...editing
}: DesktopItemsTableProps) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border sm:block">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            {showDetails && (
              <th className="w-8 p-2 font-medium">
                {groups.length > 0 && (
                  <Checkbox
                    checked={groups.every((g) => selectedNumbers.has(g.num))}
                    onCheckedChange={(checked) =>
                      checked ? selectAllVisible() : setSelectedNumbers(new Set())
                    }
                    aria-label="Маркирай всички видими продукти"
                  />
                )}
              </th>
            )}
            <th className="p-2 font-medium">№</th>
            <th className="p-2 font-medium">Снимка</th>
            <th className="p-2 font-medium">Продукт</th>
            {isAdmin && <th className="p-2 font-medium">SKU</th>}
            <th className="p-2 font-medium">Barcode</th>
            <th className="p-2 font-medium">Размер</th>
            <th className="p-2 font-medium">Бройки</th>
            <th className="p-2 font-medium">Покупна цена</th>
            <th className="p-2 font-medium">Обща стойност</th>
            {showSalePrices && <th className="p-2 font-medium">Продажна цена</th>}
            {showSalePrices && <th className="p-2 font-medium">Обща продажна стойност</th>}
            {canEdit && <th className="p-2 font-medium">Действия</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map((group, groupIdx) => (
            <DesktopProductGroupRows
              key={group.num}
              group={group}
              groupIdx={groupIdx}
              isAdmin={isAdmin}
              canEdit={canEdit}
              showDetails={showDetails}
              showSalePrices={showSalePrices}
              editingNumberNum={editingNumberNum}
              totalCols={totalCols}
              selectedNumbers={selectedNumbers}
              onToggleSelect={handleSelectClick}
              onOpenCarousel={openCarousel}
              onToggleNew={handleToggleNew}
              onEditProduct={openProductEdit}
              onRemoveGroup={setRemovingGroup}
              onRemoveItem={setRemovingItem}
              {...editing}
            />
          ))}
          {groups.length === 0 && (
            <tr>
              <td colSpan={totalCols} className="py-10 text-center text-muted-foreground">
                {isFiltered ? "Няма продукти, отговарящи на филтъра." : "Няма добавени продукти."}
              </td>
            </tr>
          )}
        </tbody>
        {groups.length > 0 && (
          <tfoot>
            <tr className="border-t bg-muted/30">
              <td className="p-2 text-muted-foreground" colSpan={labelColSpan}>
                Обща стойност (продукти)
              </td>
              <td className="p-2">{formatMoney(subtotal)}</td>
              {canEdit && <td />}
            </tr>
            <tr className="bg-muted/30 text-muted-foreground">
              <td className="p-2" colSpan={labelColSpan}>
                Такса (${SERVICE_FEE_PER_UNIT.toFixed(2)} × {totalQuantity} бр.)
              </td>
              <td className="p-2">{formatMoney(fee)}</td>
              {canEdit && <td />}
            </tr>
            <tr className="border-t bg-muted/30 font-medium">
              <td className="p-2" colSpan={labelColSpan}>
                Обща стойност с такса
              </td>
              <td className="p-2">{formatMoney(total)}</td>
              {canEdit && <td />}
            </tr>
            {showSalePrices && (
              <tr className="border-t bg-muted/30 font-medium">
                <td className="p-2" colSpan={labelColSpan}>
                  Обща продажна стойност
                </td>
                <td className="p-2">{formatEur(saleTotal)}</td>
                {canEdit && <td />}
              </tr>
            )}
          </tfoot>
        )}
      </table>
    </div>
  );
},
(prev, next) =>
  prev.groups === next.groups &&
  prev.qtyDrafts === next.qtyDrafts &&
  prev.priceDrafts === next.priceDrafts &&
  prev.pendingQty === next.pendingQty &&
  prev.pendingPrice === next.pendingPrice &&
  prev.selectedNumbers === next.selectedNumbers &&
  prev.canEdit === next.canEdit &&
  prev.isAdmin === next.isAdmin &&
  prev.showDetails === next.showDetails &&
  prev.isFiltered === next.isFiltered &&
  prev.isSaving === next.isSaving &&
  prev.totalCols === next.totalCols &&
  prev.labelColSpan === next.labelColSpan &&
  prev.subtotal === next.subtotal &&
  prev.fee === next.fee &&
  prev.total === next.total &&
  prev.totalQuantity === next.totalQuantity &&
  prev.showSalePrices === next.showSalePrices &&
  prev.saleTotal === next.saleTotal &&
  prev.editingNumberNum === next.editingNumberNum
);

interface DesktopProductGroupRowsProps extends EditingCallbacks {
  group: ItemGroup;
  groupIdx: number;
  isAdmin: boolean;
  canEdit: boolean;
  showDetails: boolean;
  showSalePrices: boolean;
  editingNumberNum: number | null;
  onStartEditNumber: (num: number | null) => void;
  onCommitEditNumber: (rows: RequestItem[], raw: string) => void;
  totalCols: number;
  selectedNumbers: Set<number>;
  onToggleSelect: (e: React.MouseEvent, groupIndex: number, num: number) => void;
  onOpenCarousel: (rows: RequestItem[]) => void;
  onToggleNew: (rows: RequestItem[], value: boolean) => void;
  onEditProduct: (item: RequestItem) => void;
  onReplaceDummy: (item: RequestItem) => void;
  onRemoveGroup: (group: ItemGroup) => void;
  onRemoveItem: (item: RequestItem) => void;
}

/** One product's <tr> rows in the desktop table, memoized so a pending
 * change on one product doesn't re-render/re-diff every other row. */
const DesktopProductGroupRows = memo(function DesktopProductGroupRows({
  group,
  groupIdx,
  isAdmin,
  canEdit,
  showDetails,
  showSalePrices,
  editingNumberNum,
  onStartEditNumber,
  onCommitEditNumber,
  totalCols,
  selectedNumbers,
  onToggleSelect,
  onOpenCarousel,
  onToggleNew,
  onEditProduct,
  onReplaceDummy,
  onRemoveGroup,
  onRemoveItem,
  pendingQty,
  pendingPrice,
  qtyDrafts,
  priceDrafts,
  onAdjustQty,
  onCommitQtyText,
  onQtyDraftChange,
  onAdjustPrice,
  onCommitPriceText,
  onPriceDraftChange,
  onSaveGroup,
  isSaving,
  resolveWarehouseColor,
  resolveWarehouseName,
  resolveSalePrice,
  onSupplierChange,
}: DesktopProductGroupRowsProps) {
  const { num, rows, isNew } = group;
  const first = rows[0];
  const imageUrl = productImagePublicUrl(first.image_path);
  const groupHasPending = rows.some(
    (r) =>
      (pendingQty[r.id] !== undefined && pendingQty[r.id] !== r.quantity) ||
      (pendingPrice[r.id] !== undefined && pendingPrice[r.id] !== r.unit_price)
  );
  const groupTotalQty = rows.reduce((sum, r) => sum + r.quantity, 0);
  const showWarehouseHeaders = new Set(rows.map((r) => r.warehouse_id ?? "")).size > 1;
  // A product ordered for several warehouses can be "new" for one and not
  // the other (a warehouse that already carries it vs. one seeing it for
  // the first time), so "new" is tracked per warehouse once there's more
  // than one -- otherwise (single warehouse) the whole group acts as one.
  const newByWarehouseKey = new Map<string, boolean>();
  for (const r of rows) {
    const key = r.warehouse_id ?? "";
    newByWarehouseKey.set(key, (newByWarehouseKey.get(key) ?? false) || r.is_new);
  }
  // Blank cells before the label so it lines up with the SKU/Barcode column
  // (checkbox?, №, Снимка, Продукт come before it).
  const leadingCols = (showDetails ? 1 : 0) + 3;

  return (
    <>
      {rows.map((item, idx) => {
        const isWarehouseStart =
          showWarehouseHeaders && (idx === 0 || rows[idx - 1].warehouse_id !== item.warehouse_id);
        const whColor = showWarehouseHeaders ? resolveWarehouseColor(item) : null;
        const warehouseKey = item.warehouse_id ?? "";
        const warehouseIsNew = newByWarehouseKey.get(warehouseKey) ?? false;
        const highlight = isAdmin && (showWarehouseHeaders ? warehouseIsNew : isNew);
        const rowBg = highlight ? "bg-blue-50 dark:bg-blue-950/40" : groupIdx % 2 === 1 ? "bg-muted/70" : "";
        const itemBg = highlight ? rowBg : whColor ? whColor.row : rowBg;
        const warehouseRows = rows.filter((r) => (r.warehouse_id ?? "") === warehouseKey);
        return (
        <Fragment key={item.id}>
          {isWarehouseStart && (
            <tr className={`${idx === 0 ? "border-t-2 border-t-foreground/30" : ""} ${rowBg}`}>
              <td colSpan={leadingCols} />
              <td
                colSpan={Math.max(totalCols - leadingCols, 1)}
                className={cn(
                  "px-2 py-1 text-xs font-semibold",
                  whColor ? whColor.header : "bg-muted/30",
                  whColor ? whColor.text : "text-muted-foreground"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>
                    <span className={cn("mr-1.5 inline-block size-2 rounded-full align-middle", whColor?.dot ?? "bg-muted-foreground/40")} />
                    Склад: {resolveWarehouseName(item) || "—"}
                  </span>
                  {isAdmin &&
                    (canEdit ? (
                      <label className="flex items-center gap-1.5 text-[11px] font-normal normal-case">
                        <Switch
                          checked={warehouseIsNew}
                          onCheckedChange={(checked) => onToggleNew(warehouseRows, checked)}
                          className="scale-75"
                        />
                        Нов
                      </label>
                    ) : (
                      warehouseIsNew && (
                        <Badge variant="secondary" className="font-normal normal-case">
                          Нов
                        </Badge>
                      )
                    ))}
                </div>
              </td>
            </tr>
          )}
        <tr className={`${idx === 0 && !isWarehouseStart ? "border-t-2 border-t-foreground/30" : ""} ${itemBg}`}>
          {showDetails && (
            <td className="p-2 align-top">
              {idx === 0 && (
                <Checkbox
                  checked={selectedNumbers.has(num)}
                  onClick={(e) => onToggleSelect(e, groupIdx, num)}
                  aria-label="Маркирай продукта (Shift+клик за диапазон)"
                />
              )}
            </td>
          )}
          <td className="p-2 align-top">
            {idx === 0 ? (
              canEdit && editingNumberNum === num ? (
                <Input
                  type="number"
                  min={1}
                  defaultValue={num}
                  autoFocus
                  className="h-7 w-16 px-1 text-sm"
                  onBlur={(e) => onCommitEditNumber(rows, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") onStartEditNumber(null);
                  }}
                />
              ) : (
                <span className="inline-flex items-center gap-1">
                  {num}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onStartEditNumber(num)}
                      className="text-muted-foreground hover:text-foreground"
                      title="Промени номера на продукта"
                    >
                      <PenLine className="size-3" />
                    </button>
                  )}
                </span>
              )
            ) : (
              ""
            )}
          </td>
          <td className="p-2 align-top">
            {idx === 0 ? (
              <button
                type="button"
                onClick={() => onOpenCarousel(rows)}
                className="relative block size-16 shrink-0 overflow-hidden rounded-md bg-muted"
                disabled={!item.product_id}
              >
                {imageUrl ? (
                  <Image src={imageUrl} alt={item.product_name} fill sizes="64px" className="object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <ImageOff className="size-4 text-muted-foreground" />
                  </div>
                )}
              </button>
            ) : null}
          </td>
          <td className="p-2 align-top">
            {idx === 0 ? (
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  {!showWarehouseHeaders &&
                    isAdmin &&
                    (canEdit ? (
                      <div className="flex flex-col items-center gap-0.5 pt-0.5" title="Маркирай продукта като нов">
                        <Switch checked={isNew} onCheckedChange={(checked) => onToggleNew(rows, checked)} />
                        <span className="text-[10px] text-muted-foreground">Нов</span>
                      </div>
                    ) : (
                      isNew && (
                        <Badge variant="secondary" className="mt-0.5">
                          Нов
                        </Badge>
                      )
                    ))}
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="font-medium">{item.product_name}</p>
                      {item.is_dummy && <Badge variant="outline">Dummy</Badge>}
                      <span className="inline-flex items-center rounded-full bg-foreground/5 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">
                        Общо: {groupTotalQty} бр.
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[item.brand, item.category_name].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {isAdmin && canEdit && item.is_dummy && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      onClick={() => onReplaceDummy(item)}
                      title="Замени с истински продукт"
                    >
                      <Replace className="size-3.5" />
                    </Button>
                  )}
                  {isAdmin && item.product_id && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      onClick={() => onEditProduct(item)}
                      title="Редактирай продукта"
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  )}
                  {canEdit && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      onClick={() => onRemoveGroup(group)}
                      title="Изтрий целия продукт"
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  )}
                </div>
              </div>
            ) : null}
          </td>
          {isAdmin && <td className="p-2 align-top text-muted-foreground">{item.sku ?? "—"}</td>}
          <td className="p-2 align-top text-muted-foreground">{item.barcode ?? "—"}</td>
          <td className="p-2 align-top">{normalizeSizeLabel(item.size) || "—"}</td>
          <td className="p-2 align-top">
            <div className="flex items-center gap-1.5">
              {isAdmin && (
                <SupplierStatusButton item={item} canEdit={canEdit} onChange={onSupplierChange} />
              )}
              {canEdit ? (
                <NumberStepper
                  committed={item.quantity}
                  pending={pendingQty[item.id]}
                  draft={qtyDrafts[item.id]}
                  size="sm"
                  min={1}
                  onAdjust={(delta) => onAdjustQty(item, delta)}
                  onCommitText={(raw) => onCommitQtyText(item, raw)}
                  onDraftChange={(raw) => onQtyDraftChange(item.id, raw)}
                />
              ) : (
                item.quantity
              )}
            </div>
          </td>
          <td className="p-2 align-top">
            {canEdit && isAdmin ? (
              <NumberStepper
                committed={item.unit_price}
                pending={pendingPrice[item.id]}
                draft={priceDrafts[item.id]}
                size="sm"
                step="0.01"
                min={0}
                prefix="$"
                onAdjust={(delta) => onAdjustPrice(item, delta)}
                onCommitText={(raw) => onCommitPriceText(item, raw)}
                onDraftChange={(raw) => onPriceDraftChange(item.id, raw)}
              />
            ) : (
              formatMoney(item.unit_price)
            )}
          </td>
          <td className="p-2 align-top font-medium">{formatMoney(item.quantity * item.unit_price)}</td>
          {showSalePrices && (
            <td className="p-2 align-top text-muted-foreground">
              {resolveSalePrice(item) != null ? formatEur(resolveSalePrice(item)!) : "—"}
            </td>
          )}
          {showSalePrices && (
            <td className="p-2 align-top font-medium">
              {resolveSalePrice(item) != null ? formatEur(resolveSalePrice(item)! * item.quantity) : "—"}
            </td>
          )}
          {canEdit && (
            <td className="p-2 align-top">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" onClick={() => onRemoveItem(item)}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
                {idx === 0 && groupHasPending && (
                  <Button
                    size="sm"
                    className="h-8 bg-blue-600 text-white hover:bg-blue-700"
                    onClick={() => onSaveGroup(rows)}
                    disabled={isSaving}
                  >
                    Запази
                  </Button>
                )}
              </div>
            </td>
          )}
        </tr>
        </Fragment>
        );
      })}
    </>
  );
},
(prev, next) => {
  if (prev.group !== next.group) return false;
  if (prev.groupIdx !== next.groupIdx) return false;
  if (prev.isAdmin !== next.isAdmin || prev.canEdit !== next.canEdit || prev.showDetails !== next.showDetails) {
    return false;
  }
  if (prev.totalCols !== next.totalCols) return false;
  if (prev.showSalePrices !== next.showSalePrices) return false;
  if (prev.isSaving !== next.isSaving) return false;
  if (prev.selectedNumbers.has(next.group.num) !== next.selectedNumbers.has(next.group.num)) return false;
  if ((prev.editingNumberNum === next.group.num) !== (next.editingNumberNum === next.group.num)) return false;
  for (const row of next.group.rows) {
    if (prev.pendingQty[row.id] !== next.pendingQty[row.id]) return false;
    if (prev.pendingPrice[row.id] !== next.pendingPrice[row.id]) return false;
    if (prev.qtyDrafts[row.id] !== next.qtyDrafts[row.id]) return false;
    if (prev.priceDrafts[row.id] !== next.priceDrafts[row.id]) return false;
  }
  return true;
});

interface MobileProductCardProps extends EditingCallbacks {
  group: ItemGroup;
  groupIdx: number;
  isAdmin: boolean;
  canEdit: boolean;
  showDetails: boolean;
  showSalePrices: boolean;
  editingNumberNum: number | null;
  onStartEditNumber: (num: number | null) => void;
  onCommitEditNumber: (rows: RequestItem[], raw: string) => void;
  selectedNumbers: Set<number>;
  onToggleSelect: (e: React.MouseEvent, groupIndex: number, num: number) => void;
  onOpenCarousel: (rows: RequestItem[]) => void;
  onToggleNew: (rows: RequestItem[], value: boolean) => void;
  onEditProduct: (item: RequestItem) => void;
  onReplaceDummy: (item: RequestItem) => void;
  onRemoveGroup: (group: ItemGroup) => void;
  onRemoveItem: (item: RequestItem) => void;
}

/** One product's mobile card -- covers both the admin layout (SKU/barcode,
 * editable price) and the simpler non-admin layout. Memoized so a pending
 * change on one product doesn't re-render every other card in the list. */
const MobileProductCard = memo(function MobileProductCard({
  group,
  groupIdx,
  isAdmin,
  canEdit,
  showDetails,
  showSalePrices,
  editingNumberNum,
  onStartEditNumber,
  onCommitEditNumber,
  selectedNumbers,
  onToggleSelect,
  onOpenCarousel,
  onToggleNew,
  onEditProduct,
  onReplaceDummy,
  onRemoveGroup,
  onRemoveItem,
  pendingQty,
  pendingPrice,
  qtyDrafts,
  priceDrafts,
  onAdjustQty,
  onCommitQtyText,
  onQtyDraftChange,
  onAdjustPrice,
  onCommitPriceText,
  onPriceDraftChange,
  onSaveGroup,
  isSaving,
  resolveWarehouseColor,
  resolveWarehouseName,
  resolveSalePrice,
  onSupplierChange,
}: MobileProductCardProps) {
  const { num, rows, isNew } = group;
  const first = rows[0];
  const imageUrl = productImagePublicUrl(first.image_path);
  const highlight = isAdmin && isNew;
  const groupBg = highlight ? "bg-blue-50 dark:bg-blue-950/40" : groupIdx % 2 === 1 ? "bg-muted/70" : "";
  const groupHasPending = rows.some(
    (r) =>
      (pendingQty[r.id] !== undefined && pendingQty[r.id] !== r.quantity) ||
      (pendingPrice[r.id] !== undefined && pendingPrice[r.id] !== r.unit_price)
  );
  const groupTotalQty = rows.reduce((sum, r) => sum + r.quantity, 0);
  const showWarehouseHeaders = new Set(rows.map((r) => r.warehouse_id ?? "")).size > 1;
  // See the desktop table's identical map for why "new" is tracked per
  // warehouse once a product spans more than one.
  const newByWarehouseKey = new Map<string, boolean>();
  for (const r of rows) {
    const key = r.warehouse_id ?? "";
    newByWarehouseKey.set(key, (newByWarehouseKey.get(key) ?? false) || r.is_new);
  }

  return (
    <div className={`rounded-lg border p-3 ${groupBg}`}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => onOpenCarousel(rows)}
          className="relative block size-20 shrink-0 overflow-hidden rounded-md bg-muted"
          disabled={!first.product_id}
        >
          {imageUrl ? (
            <Image src={imageUrl} alt={first.product_name} fill sizes="80px" className="object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <ImageOff className="size-5 text-muted-foreground" />
            </div>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {showDetails && (
              <Checkbox
                checked={selectedNumbers.has(num)}
                onClick={(e) => onToggleSelect(e, groupIdx, num)}
                aria-label="Маркирай продукта (Shift+клик за диапазон)"
              />
            )}
            {canEdit && editingNumberNum === num ? (
              <Input
                type="number"
                min={1}
                defaultValue={num}
                autoFocus
                className="h-8 w-16 shrink-0 px-1 text-base font-bold"
                onBlur={(e) => onCommitEditNumber(rows, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") onStartEditNumber(null);
                }}
              />
            ) : (
              <Badge
                variant="outline"
                className={cn("shrink-0 px-2.5 py-1 text-base font-bold", canEdit && "cursor-pointer")}
                onClick={() => canEdit && onStartEditNumber(num)}
                title={canEdit ? "Промени номера на продукта" : undefined}
              >
                №{num}
              </Badge>
            )}
            {!showWarehouseHeaders &&
              isAdmin &&
              (canEdit ? (
                <div className="flex items-center gap-1.5" title="Маркирай продукта като нов">
                  <Switch checked={isNew} onCheckedChange={(checked) => onToggleNew(rows, checked)} />
                  <span className="text-[10px] text-muted-foreground">Нов</span>
                </div>
              ) : (
                isNew && <Badge variant="secondary">Нов</Badge>
              ))}
            <div className="ml-auto flex items-center gap-0.5">
              {isAdmin && canEdit && first.is_dummy && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  onClick={() => onReplaceDummy(first)}
                  title="Замени с истински продукт"
                >
                  <Replace className="size-3.5" />
                </Button>
              )}
              {isAdmin && first.product_id && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  onClick={() => onEditProduct(first)}
                  title="Редактирай продукта"
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  onClick={() => onRemoveGroup(group)}
                  title="Изтрий целия продукт"
                >
                  <Trash2 className="size-3.5 text-destructive" />
                </Button>
              )}
            </div>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-medium">{first.product_name}</p>
            {first.is_dummy && <Badge variant="outline">Dummy</Badge>}
            <span className="inline-flex shrink-0 items-center rounded-full bg-foreground/5 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">
              Общо: {groupTotalQty} бр.
            </span>
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {[first.brand, first.category_name].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      {isAdmin ? (
        <div className="mt-2 space-y-1.5">
          {rows.map((item, idx) => {
            const isWarehouseStart =
              showWarehouseHeaders && (idx === 0 || rows[idx - 1].warehouse_id !== item.warehouse_id);
            const whColor = showWarehouseHeaders ? resolveWarehouseColor(item) : null;
            const warehouseKey = item.warehouse_id ?? "";
            const warehouseIsNew = newByWarehouseKey.get(warehouseKey) ?? false;
            const warehouseRows = rows.filter((r) => (r.warehouse_id ?? "") === warehouseKey);
            return (
            <Fragment key={item.id}>
              {isWarehouseStart && (
                <div
                  className={cn(
                    "mt-1 flex items-center justify-between gap-1.5 rounded-md px-2 py-1 text-xs font-semibold first:mt-0",
                    whColor ? cn(whColor.header, whColor.text) : "bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span>
                    <span className={cn("mr-1.5 inline-block size-2 rounded-full align-middle", whColor?.dot ?? "bg-muted-foreground/40")} />
                    Склад: {resolveWarehouseName(item) || "—"}
                  </span>
                  {showWarehouseHeaders &&
                    (canEdit ? (
                      <label className="flex items-center gap-1.5 text-[11px] font-normal normal-case">
                        <Switch
                          checked={warehouseIsNew}
                          onCheckedChange={(checked) => onToggleNew(warehouseRows, checked)}
                          className="scale-75"
                        />
                        Нов
                      </label>
                    ) : (
                      warehouseIsNew && (
                        <Badge variant="secondary" className="font-normal normal-case">
                          Нов
                        </Badge>
                      )
                    ))}
                </div>
              )}
            <div className={cn("rounded-md px-2 py-1.5", whColor ? whColor.row : "bg-background/60")}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <SupplierStatusButton item={item} canEdit={canEdit} onChange={onSupplierChange} />
                  <p className="truncate text-xs text-muted-foreground">
                    {item.size ? `${normalizeSizeLabel(item.size)} · ` : ""}
                    {item.sku ? `SKU ${item.sku} · ` : ""}
                    {item.barcode ?? "—"}
                  </p>
                </div>
                {canEdit && (
                  <Button variant="ghost" size="icon" onClick={() => onRemoveItem(item)}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                )}
              </div>
              {canEdit ? (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Цена:</span>
                    <NumberStepper
                      committed={item.unit_price}
                      pending={pendingPrice[item.id]}
                      draft={priceDrafts[item.id]}
                      size="sm"
                      step="0.01"
                      min={0}
                      prefix="$"
                      onAdjust={(delta) => onAdjustPrice(item, delta)}
                      onCommitText={(raw) => onCommitPriceText(item, raw)}
                      onDraftChange={(raw) => onPriceDraftChange(item.id, raw)}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.size && (
                      <span className="text-xs font-medium text-muted-foreground">
                        {normalizeSizeLabel(item.size)}
                      </span>
                    )}
                    <NumberStepper
                      committed={item.quantity}
                      pending={pendingQty[item.id]}
                      draft={qtyDrafts[item.id]}
                      size="lg"
                      min={1}
                      onAdjust={(delta) => onAdjustQty(item, delta)}
                      onCommitText={(raw) => onCommitQtyText(item, raw)}
                      onDraftChange={(raw) => onQtyDraftChange(item.id, raw)}
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  <span>Цена: {formatMoney(item.unit_price)}</span>
                  <span>· {item.size ? `${normalizeSizeLabel(item.size)} - ` : ""}{item.quantity} бр.</span>
                  <span>· Общо: {formatMoney(item.quantity * item.unit_price)}</span>
                </div>
              )}
              {showSalePrices && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Продажна:{" "}
                  {resolveSalePrice(item) != null
                    ? `${formatEur(resolveSalePrice(item)!)} · Общо: ${formatEur(resolveSalePrice(item)! * item.quantity)}`
                    : "—"}
                </p>
              )}
            </div>
            </Fragment>
            );
          })}
        </div>
      ) : (
        <div className="mt-2 space-y-1.5">
          {rows.map((item, idx) => {
            const pending = pendingQty[item.id];
            const hasPending = pending !== undefined && pending !== item.quantity;
            const colorClass = hasPending ? pendingColor(pending, item.quantity) : "";
            const isWarehouseStart =
              showWarehouseHeaders && (idx === 0 || rows[idx - 1].warehouse_id !== item.warehouse_id);
            const whColor = showWarehouseHeaders ? resolveWarehouseColor(item) : null;
            return (
              <Fragment key={item.id}>
              {isWarehouseStart && (
                <p
                  className={cn(
                    "mt-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold first:mt-0",
                    whColor ? cn(whColor.header, whColor.text) : "bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span className={cn("inline-block size-2 rounded-full", whColor?.dot ?? "bg-muted-foreground/40")} />
                  Склад: {resolveWarehouseName(item) || "—"}
                </p>
              )}
              <div
                className={cn(
                  "flex items-center justify-between gap-3 rounded-md px-3 py-2",
                  whColor ? whColor.row : "bg-background/60"
                )}
              >
                <div className="flex items-center gap-2">
                  {canEdit && (
                    <Button variant="ghost" size="icon" onClick={() => onRemoveItem(item)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  )}
                  <div>
                    <p className="text-base font-medium">{normalizeSizeLabel(item.size) || "—"}</p>
                    {hasPending ? (
                      <p className="text-sm">
                        <span className="text-muted-foreground">
                          {formatMoney(item.quantity * item.unit_price)}
                        </span>{" "}
                        →{" "}
                        <span className={cn("font-semibold", colorClass)}>
                          {formatMoney(pending * item.unit_price)}
                        </span>
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">{formatMoney(item.unit_price)}</p>
                    )}
                    {showSalePrices && (
                      <p className="text-xs text-muted-foreground">
                        Продажна:{" "}
                        {resolveSalePrice(item) != null
                          ? `${formatEur(resolveSalePrice(item)!)} · Общо: ${formatEur(resolveSalePrice(item)! * item.quantity)}`
                          : "—"}
                      </p>
                    )}
                  </div>
                </div>
                {canEdit ? (
                  <NumberStepper
                    committed={item.quantity}
                    pending={pending}
                    draft={qtyDrafts[item.id]}
                    size="lg"
                    min={1}
                    onAdjust={(delta) => onAdjustQty(item, delta)}
                    onCommitText={(raw) => onCommitQtyText(item, raw)}
                    onDraftChange={(raw) => onQtyDraftChange(item.id, raw)}
                  />
                ) : (
                  <span className="text-lg font-semibold">{item.quantity} бр.</span>
                )}
              </div>
              </Fragment>
            );
          })}
        </div>
      )}

      {groupHasPending && (
        <Button
          className="mt-2 h-12 w-full bg-blue-600 text-base font-semibold text-white hover:bg-blue-700"
          onClick={() => onSaveGroup(rows)}
          disabled={isSaving}
        >
          Запази
        </Button>
      )}

      {!isAdmin && (
        <div className="mt-2 flex items-center justify-between border-t pt-2">
          <span className="text-sm font-medium text-muted-foreground">Обща стойност</span>
          <span className="text-base font-semibold">
            {formatMoney(rows.reduce((sum, r) => sum + r.quantity * r.unit_price, 0))}
          </span>
        </div>
      )}
    </div>
  );
},
(prev, next) => {
  if (prev.group !== next.group) return false;
  if (prev.groupIdx !== next.groupIdx) return false;
  if (prev.isAdmin !== next.isAdmin || prev.canEdit !== next.canEdit || prev.showDetails !== next.showDetails) {
    return false;
  }
  if (prev.isSaving !== next.isSaving) return false;
  if (prev.selectedNumbers.has(next.group.num) !== next.selectedNumbers.has(next.group.num)) return false;
  if ((prev.editingNumberNum === next.group.num) !== (next.editingNumberNum === next.group.num)) return false;
  for (const row of next.group.rows) {
    if (prev.pendingQty[row.id] !== next.pendingQty[row.id]) return false;
    if (prev.pendingPrice[row.id] !== next.pendingPrice[row.id]) return false;
    if (prev.qtyDrafts[row.id] !== next.qtyDrafts[row.id]) return false;
    if (prev.priceDrafts[row.id] !== next.priceDrafts[row.id]) return false;
  }
  return true;
});

function RequestMultiSelect({
  allLabel,
  countLabel,
  options,
  selected,
  onChange,
  withIcons = false,
}: {
  withIcons?: boolean;
  allLabel: string;
  countLabel: (count: number) => string;
  options: string[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [open, setOpen] = useState(false);

  function toggle(name: string) {
    const next = new Set(selected);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange(next);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="justify-between font-normal">
          {selected.size === 0 ? allLabel : countLabel(selected.size)}
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <div className="max-h-72 space-y-0.5 overflow-y-auto">
          {options.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => toggle(name)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <Check className={cn("size-4 shrink-0", selected.has(name) ? "opacity-100" : "opacity-0")} />
              {withIcons && <CategoryIcon name={name} className="text-muted-foreground" />}
              {name}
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
