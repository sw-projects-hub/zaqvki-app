-- Every ordered unit carries a flat $1.50 service fee. The overview view
-- should surface the real (fee-inclusive) cost as total_value, alongside the
-- product-only subtotal, so lists/dashboards reflect actual spend against
-- budget.
create or replace view public.request_overview
  with (security_invoker = true) as
select
  r.id as request_id,
  r.request_number,
  r.created_by,
  r.created_at,
  rv.id as current_version_id,
  rv.version_number,
  rv.name,
  rv.budget,
  rv.status,
  rv.created_by as version_created_by,
  rv.created_at as version_created_at,
  rv.locked_by,
  rv.locked_at,
  rv.last_edited_by,
  rv.last_edited_at,
  coalesce(sum(ri.quantity * ri.unit_price), 0) + coalesce(sum(ri.quantity), 0) * 1.5 as total_value,
  count(distinct ri.product_number) as product_count,
  coalesce(sum(ri.quantity * ri.unit_price), 0) as subtotal,
  coalesce(sum(ri.quantity), 0) as total_quantity
from public.requests r
join lateral (
  select * from public.request_versions v
  where v.request_id = r.id
  order by v.version_number desc
  limit 1
) rv on true
left join public.request_items ri on ri.request_version_id = rv.id
group by
  r.id, r.request_number, r.created_by, r.created_at,
  rv.id, rv.version_number, rv.name, rv.budget, rv.status,
  rv.created_by, rv.created_at, rv.locked_by, rv.locked_at,
  rv.last_edited_by, rv.last_edited_at;
