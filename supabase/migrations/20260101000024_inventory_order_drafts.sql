-- The "Поръчай" quantities entered in Наличности lived only in React state,
-- so navigating away (switching tabs, a background tab reload, etc.) wiped
-- everything the admin had typed with no way to recover it. Persist these
-- as drafts, mirroring the existing inventory_hidden_variants pattern, so
-- they survive reloads/navigation and only clear when the admin removes
-- them or actually places the order.
create table public.inventory_order_drafts (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.inventory_order_drafts enable row level security;

create policy "inventory_order_drafts_admin_all" on public.inventory_order_drafts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
