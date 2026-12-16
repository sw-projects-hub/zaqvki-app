-- Each inventory/incoming upload now belongs to one warehouse, so Наличности
-- can show every warehouse's stock side by side instead of one mixed total.
alter table public.inventory_uploads
  add column warehouse_id uuid references public.warehouses(id) on delete cascade;

-- Everything uploaded before this existed was the first warehouse's files
-- (the only one in use at the time) -- attribute it there.
update public.inventory_uploads
  set warehouse_id = (select id from public.warehouses order by sort_order limit 1)
  where warehouse_id is null;
