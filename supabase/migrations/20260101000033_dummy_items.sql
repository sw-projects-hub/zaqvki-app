-- A "dummy" item is a placeholder row on a request: just a name, price and
-- quantity, no catalog product behind it yet (product_id/variant_id/sku/
-- barcode/image_path all null). Used when ordering something brand new that
-- doesn't have a real SKU/photo yet -- rather than block on catalog setup
-- mid-order, add a dummy line now and replace it with the real product
-- later (see replaceDummyItem in src/app/(app)/requests/actions.ts).
alter table public.request_items add column is_dummy boolean not null default false;
