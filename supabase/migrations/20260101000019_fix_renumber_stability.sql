-- Bug fix: renumber_request_items() ordered groups by `min(created_at)`
-- alone. Any request whose items were bulk-inserted (Shopify import,
-- pasted/CSV import, "add multiple products" flows, the inventory
-- "order" feature, etc.) has many/most rows sharing the *exact same*
-- timestamp, since they're all written in one statement under one `now()`.
-- Postgres does not guarantee a stable order among tied ORDER BY keys --
-- it can (and did) return a different arbitrary order across repeated
-- calls to this function, which re-shuffled product_number assignments
-- for existing items every time it ran. Adding a secondary, never-changing
-- tiebreaker (the smallest item id in the group) makes the ordering fully
-- deterministic: once computed, it stays identical on every future call.
create or replace function public.renumber_request_items(p_version_id uuid)
returns void
language plpgsql
as $$
begin
  with keyed as (
    select id, coalesce(product_id::text, sku, barcode, product_name) as grp_key, created_at
    from public.request_items
    where request_version_id = p_version_id
  ),
  grouped as (
    select grp_key, min(created_at) as first_added, min(id::text) as tiebreak
    from keyed
    group by grp_key
  ),
  ordered as (
    select grp_key, row_number() over (order by first_added, tiebreak) as rn
    from grouped
  )
  update public.request_items ri
    set product_number = o.rn
    from keyed k
    join ordered o on o.grp_key = k.grp_key
    where ri.id = k.id and ri.product_number is distinct from o.rn;
end;
$$;
