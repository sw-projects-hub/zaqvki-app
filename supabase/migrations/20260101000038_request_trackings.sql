-- Shipment tracking numbers of a request, one or more per warehouse.
-- They belong to the request itself (not to a version), so they survive
-- "Редактиране (нова версия)".
create table public.request_trackings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  tracking_number text not null check (length(btrim(tracking_number)) > 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index request_trackings_request_id_idx on public.request_trackings(request_id);

alter table public.request_trackings enable row level security;

create policy request_trackings_select_all on public.request_trackings
  for select to authenticated using (true);
create policy request_trackings_insert_admin on public.request_trackings
  for insert to authenticated with check (public.is_admin());
create policy request_trackings_update_admin on public.request_trackings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy request_trackings_delete_admin on public.request_trackings
  for delete to authenticated using (public.is_admin());
