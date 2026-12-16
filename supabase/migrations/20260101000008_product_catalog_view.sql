-- One row per product with its category name, primary image, all variants as
-- jsonb, and a flattened search blob -- makes the product list/search/filter
-- screen a single query instead of N+1 joins from the client.
create view public.product_catalog
  with (security_invoker = true) as
select
  p.id as product_id,
  p.name,
  p.brand,
  p.category_id,
  c.name as category_name,
  p.note,
  p.source,
  p.created_by,
  p.created_at,
  p.updated_at,
  img.primary_image_path,
  coalesce(img.image_count, 0) as image_count,
  coalesce(v.variants, '[]'::jsonb) as variants,
  coalesce(v.has_price, false) as has_price,
  lower(
    p.name || ' ' || coalesce(p.brand, '') || ' ' || coalesce(c.name, '') || ' ' ||
    coalesce(v.sku_blob, '') || ' ' || coalesce(v.barcode_blob, '') || ' ' || coalesce(v.size_blob, '')
  ) as search_text
from public.products p
left join public.categories c on c.id = p.category_id
left join lateral (
  select
    pi.storage_path as primary_image_path,
    (select count(*) from public.product_images pi2 where pi2.product_id = p.id) as image_count
  from public.product_images pi
  where pi.product_id = p.id
  order by pi.is_primary desc, pi.sort_order asc, pi.created_at asc
  limit 1
) img on true
left join lateral (
  select
    jsonb_agg(
      jsonb_build_object(
        'id', pv.id, 'size', pv.size, 'sku', pv.sku,
        'barcode', pv.barcode, 'purchase_price', pv.purchase_price
      )
      order by pv.size nulls first, pv.created_at
    ) as variants,
    bool_or(pv.purchase_price is not null) as has_price,
    string_agg(pv.sku, ' ') as sku_blob,
    string_agg(pv.barcode, ' ') as barcode_blob,
    string_agg(pv.size, ' ') as size_blob
  from public.product_variants pv
  where pv.product_id = p.id
) v on true;
