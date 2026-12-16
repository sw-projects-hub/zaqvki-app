-- Revert 20260101000020: that migration changed renumber_request_items()
-- to permanently preserve existing numbers and only append new ones. The
-- actual desired behavior is simpler: renumber sequentially by add-order
-- every time (1st product added = 1, 2nd = 2, ...), same as it always
-- worked -- just with the deterministic tiebreak from 20260101000019 kept,
-- so simultaneous bulk-adds no longer reshuffle on repeat calls.
alter table public.request_items alter column product_number set default 1;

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
