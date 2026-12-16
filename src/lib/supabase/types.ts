export type Role = "admin" | "user";
export type RequestStatus = "draft" | "locked";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  tag_rules: string[];
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  min_sale_price_eur: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  size: string | null;
  sku: string | null;
  barcode: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductImage {
  id: string;
  product_id: string;
  storage_path: string;
  is_primary: boolean;
  sort_order: number;
  created_at: string;
}

export interface Product {
  id: string;
  name: string;
  brand: string | null;
  tags: string[];
  purchase_price: number | null;
  sale_price_eur: number | null;
  note: string | null;
  source: "manual" | "import";
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface VariantSummary {
  id: string;
  size: string | null;
  sku: string | null;
  barcode: string | null;
}

export interface ProductCatalogRow {
  product_id: string;
  name: string;
  brand: string | null;
  tags: string[];
  purchase_price: number | null;
  sale_price_eur: number | null;
  note: string | null;
  source: "manual" | "import";
  created_by: string | null;
  created_at: string;
  updated_at: string;
  primary_image_path: string | null;
  image_count: number;
  variants: VariantSummary[];
  search_text: string;
}

export interface ProductPriceHistoryRow {
  id: string;
  product_id: string;
  purchase_price: number;
  source: "manual" | "request_item";
  request_id: string | null;
  changed_by: string | null;
  created_at: string;
}

export interface RequestRow {
  id: string;
  request_number: number;
  created_by: string | null;
  created_at: string;
  deleted_at: string | null;
  deleted_by: string | null;
  archived_at: string | null;
  archived_by: string | null;
}

export interface RequestTracking {
  id: string;
  request_id: string;
  warehouse_id: string;
  tracking_number: string;
  packages: number;
  created_by: string | null;
  created_at: string;
}

export interface RequestVersion {
  id: string;
  request_id: string;
  version_number: number;
  name: string;
  budget: number;
  status: RequestStatus;
  based_on_version_id: string | null;
  created_by: string | null;
  created_at: string;
  locked_by: string | null;
  locked_at: string | null;
  last_edited_by: string | null;
  last_edited_at: string;
}

/** Manual mark of whether the supplier has a request line. */
export type SupplierStatus = "ok" | "diff" | "none";

export interface RequestItem {
  id: string;
  request_version_id: string;
  product_id: string | null;
  variant_id: string | null;
  product_number: number;
  product_name: string;
  brand: string | null;
  category_name: string | null;
  sku: string | null;
  barcode: string | null;
  size: string | null;
  image_path: string | null;
  quantity: number;
  unit_price: number;
  is_new: boolean;
  is_dummy: boolean;
  warehouse_id: string | null;
  warehouse_name: string | null;
  supplier_status: SupplierStatus | null;
  supplier_qty: number | null;
  created_at: string;
  updated_at: string;
}

export interface Warehouse {
  id: string;
  name: string;
  sku_prefix: string | null;
  barcode_prefix: string | null;
  color: string | null;
  sort_order: number;
  created_at: string;
}

export interface RequestOverviewRow {
  request_id: string;
  request_number: number;
  created_by: string | null;
  created_at: string;
  current_version_id: string;
  version_number: number;
  name: string;
  budget: number;
  status: RequestStatus;
  version_created_by: string | null;
  version_created_at: string;
  locked_by: string | null;
  locked_at: string | null;
  last_edited_by: string | null;
  last_edited_at: string;
  total_value: number;
  product_count: number;
  subtotal: number;
  total_quantity: number;
  archived_at: string | null;
  archived_by: string | null;
}

export interface ActivityLogRow {
  id: string;
  entity_type: string;
  entity_id: string | null;
  request_id: string | null;
  action: string;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  actor_id: string | null;
  created_at: string;
}

export type InventoryUploadType = "warehouse" | "incoming";

export interface InventoryUpload {
  id: string;
  type: InventoryUploadType;
  file_name: string;
  enabled: boolean;
  warehouse_id: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface InventoryUploadItem {
  id: string;
  upload_id: string;
  sku: string;
  barcode: string | null;
  product_name: string | null;
  quantity: number;
  month_sales: number;
  created_at: string;
}

export interface InventoryHiddenVariant {
  id: string;
  variant_id: string;
  hidden_by: string | null;
  created_at: string;
}
