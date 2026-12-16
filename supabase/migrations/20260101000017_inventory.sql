-- ============================================================
-- Inventory reconciliation: admin uploads a warehouse "наличности"
-- export and one or more incoming "заявка" exports, matches them
-- against our own product catalog by SKU, and sums quantities per
-- SKU across whichever uploads are currently enabled.
-- ============================================================

create table public.inventory_uploads (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('warehouse', 'incoming')),
  file_name text not null,
  enabled boolean not null default true,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.inventory_upload_items (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references public.inventory_uploads(id) on delete cascade,
  sku text not null,
  barcode text,
  product_name text,
  quantity integer not null default 0,
  created_at timestamptz not null default now()
);

create index inventory_upload_items_upload_id_idx on public.inventory_upload_items(upload_id);
create index inventory_upload_items_sku_idx on public.inventory_upload_items(lower(sku));

alter table public.inventory_uploads enable row level security;
alter table public.inventory_upload_items enable row level security;

-- Fully admin-only in both directions: the page itself is gated to admins,
-- and the underlying warehouse/incoming quantities aren't meant for the
-- regular "user" role to see at all.
create policy inventory_uploads_admin_all on public.inventory_uploads
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy inventory_upload_items_admin_all on public.inventory_upload_items
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
