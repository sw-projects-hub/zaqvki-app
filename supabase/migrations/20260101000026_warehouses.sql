-- Multi-warehouse ordering: the same product can now be ordered for several
-- warehouses within one request. Each warehouse has its own SKU/Barcode
-- prefix, configured from the new Настройки page.
create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku_prefix text,
  barcode_prefix text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.warehouses enable row level security;

create policy "warehouses_select_all" on public.warehouses for select to authenticated using (true);
create policy "warehouses_write_admin" on public.warehouses for insert to authenticated with check (public.is_admin());
create policy "warehouses_update_admin" on public.warehouses for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "warehouses_delete_admin" on public.warehouses for delete to authenticated using (public.is_admin());

insert into public.warehouses (name, sort_order) values
  ('Хърватия', 1),
  ('Словакия', 2);

-- request_items snapshot the warehouse (like every other display field here)
-- so a locked/submitted request's rows never change if a warehouse is later
-- renamed, re-prefixed, or deleted.
alter table public.request_items
  add column warehouse_id uuid references public.warehouses(id) on delete set null,
  add column warehouse_name text;

-- The "Поръчай" quantities in Наличности are now entered per warehouse, so a
-- draft is keyed by (variant, warehouse) instead of just variant. These are
-- just in-progress, re-enterable UI state, safe to clear on this schema
-- change.
delete from public.inventory_order_drafts;
alter table public.inventory_order_drafts drop constraint inventory_order_drafts_variant_id_key;
alter table public.inventory_order_drafts
  add column warehouse_id uuid not null references public.warehouses(id) on delete cascade;
alter table public.inventory_order_drafts
  add constraint inventory_order_drafts_variant_warehouse_key unique (variant_id, warehouse_id);
