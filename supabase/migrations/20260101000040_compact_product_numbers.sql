-- "Преномериране": closes the gaps in a version's product numbers
-- (2, 5, 6, 9 -> 1, 2, 3, 4) keeping the current order. All lines of one
-- product (sizes / warehouses) share a number, so they move together.
-- Runs as the caller, so RLS and the "locked version" triggers still apply.
-- Returns how many lines got a new number.
create or replace function public.compact_product_numbers(p_version_id uuid)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  with mapping as (
    select product_number as old_number,
           dense_rank() over (order by product_number) as new_number
    from (
      select distinct product_number
      from public.request_items
      where request_version_id = p_version_id
    ) d
  )
  update public.request_items ri
     set product_number = m.new_number
    from mapping m
   where ri.request_version_id = p_version_id
     and ri.product_number = m.old_number
     and ri.product_number <> m.new_number;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.compact_product_numbers(uuid) to authenticated;
