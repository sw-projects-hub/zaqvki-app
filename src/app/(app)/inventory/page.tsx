import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { buildInventorySummary } from "./aggregate";
import { InventoryClient } from "./inventory-client";
import type {
  Category,
  InventoryUpload,
  InventoryUploadItem,
  ProductCatalogRow,
  RequestOverviewRow,
  Warehouse,
} from "@/lib/supabase/types";

export default async function InventoryPage() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const supabase = await createClient();

  const [
    { data: uploads },
    { data: catalog },
    { data: categories },
    { data: draftRequests },
    { data: hidden },
    { data: orderDraftRows },
    { data: warehouses },
  ] = await Promise.all([
    supabase.from("inventory_uploads").select("*").order("created_at", { ascending: false }),
    supabase.from("product_catalog").select("*"),
    supabase.from("categories").select("*").order("name"),
    supabase
      .from("request_overview")
      .select("request_id, request_number, name, current_version_id, status")
      .eq("status", "draft")
      .is("archived_at", null)
      .order("request_number", { ascending: false }),
    supabase.from("inventory_hidden_variants").select("variant_id"),
    supabase.from("inventory_order_drafts").select("variant_id, warehouse_id, quantity"),
    supabase.from("warehouses").select("*").order("sort_order"),
  ]);

  const allUploads = (uploads as InventoryUpload[]) ?? [];
  const enabledIds = allUploads.filter((u) => u.enabled).map((u) => u.id);

  // PostgREST caps any single unpaginated select at `max_rows` (1000 locally)
  // -- a warehouse export alone can be several thousand rows, so page
  // through until a short page tells us we've reached the end.
  let items: InventoryUploadItem[] = [];
  if (enabledIds.length > 0) {
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data } = await supabase
        .from("inventory_upload_items")
        .select("id, upload_id, sku, barcode, product_name, quantity, month_sales, created_at")
        .in("upload_id", enabledIds)
        .range(from, from + pageSize - 1);
      const batch = (data as InventoryUploadItem[]) ?? [];
      items = items.concat(batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }
  }

  const summary = buildInventorySummary(allUploads, items, (catalog as ProductCatalogRow[]) ?? []);
  const hiddenVariantIds = (hidden ?? []).map((h) => h.variant_id as string);
  const orderDrafts = (orderDraftRows ?? []).map((r) => ({
    variantId: r.variant_id as string,
    warehouseId: r.warehouse_id as string,
    quantity: r.quantity as number,
  }));

  return (
    <InventoryClient
      uploads={allUploads}
      summary={summary}
      categories={(categories as Category[]) ?? []}
      draftRequests={(draftRequests as RequestOverviewRow[]) ?? []}
      hiddenVariantIds={hiddenVariantIds}
      orderDrafts={orderDrafts}
      warehouses={(warehouses as Warehouse[]) ?? []}
    />
  );
}
