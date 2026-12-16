-- Archiving lets admins declutter the requests list without deleting
-- anything -- distinct from the trash (deleted_at), which is a destructive
-- soft-delete. Archived requests disappear from the default list for
-- everyone (admin included) and only resurface on the admin-only archive
-- page, so regular users never see them at all.
alter table public.requests
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles(id) on delete set null;

create index requests_archived_at_idx on public.requests(archived_at);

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
  coalesce(sum(ri.quantity), 0) as total_quantity,
  r.archived_at,
  r.archived_by
from public.requests r
join lateral (
  select * from public.request_versions v
  where v.request_id = r.id
  order by v.version_number desc
  limit 1
) rv on true
left join public.request_items ri on ri.request_version_id = rv.id
where r.deleted_at is null
group by
  r.id, r.request_number, r.created_by, r.created_at, r.archived_at, r.archived_by,
  rv.id, rv.version_number, rv.name, rv.budget, rv.status,
  rv.created_by, rv.created_at, rv.locked_by, rv.locked_at,
  rv.last_edited_by, rv.last_edited_at;
