-- The previous fix (0000019) made renumbering deterministic, but the
-- function still recomputed EVERY item's product_number from scratch on
-- every call. That's still wrong on its own: it means adding one new
-- product to a request could, in principle, reassign the numbers of
-- products that were already there. Numbers must never change once
-- assigned to an existing product in a version.
--
-- New contract: 0 means "not yet numbered". New rows are inserted with
-- product_number = 0 (see mergeItemsIntoVersion in requests/actions.ts).
-- renumber_request_items() now ONLY assigns fresh numbers to groups that
-- are entirely unnumbered (0) -- any group that already has a real number
-- keeps it forever, untouched, no matter how many times this runs or how
-- many other items are added/removed around it.
alter table public.request_items alter column product_number set default 0;

create or replace function public.renumber_request_items(p_version_id uuid)
returns void
language plpgsql
as $$
declare
  v_max int;
begin
  select coalesce(max(product_number), 0) into v_max
  from public.request_items
  where request_version_id = p_version_id;

  with keyed as (
    select id, coalesce(product_id::text, sku, barcode, product_name) as grp_key, created_at, product_number
    from public.request_items
    where request_version_id = p_version_id
  ),
  group_info as (
    -- max(product_number) is 0 only if every row in the group is still
    -- unnumbered; otherwise it's the group's one real, already-assigned
    -- number (e.g. a newly added size variant of an already-numbered
    -- product comes in as 0 but the rest of the group carries the real
    -- number, so this picks that real number back up for it).
    select grp_key, min(created_at) as first_added, min(id::text) as tiebreak,
           max(product_number) as existing_number
    from keyed
    group by grp_key
  ),
  new_numbers as (
    select grp_key, v_max + row_number() over (order by first_added, tiebreak) as rn
    from group_info
    where existing_number = 0
  )
  update public.request_items ri
    set product_number = coalesce(n.rn, g.existing_number)
    from keyed k
    join group_info g on g.grp_key = k.grp_key
    left join new_numbers n on n.grp_key = g.grp_key
    where ri.id = k.id
      and ri.product_number is distinct from coalesce(n.rn, g.existing_number);
end;
$$;
