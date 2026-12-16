-- Lets an admin declutter the inventory summary by hiding variants they
-- don't currently care about, without touching the underlying quantities --
-- purely a display-side "shelve this row" toggle, admin-only like the rest
-- of the inventory feature.
create table public.inventory_hidden_variants (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants(id) on delete cascade,
  hidden_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.inventory_hidden_variants enable row level security;

create policy inventory_hidden_variants_admin_all on public.inventory_hidden_variants
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
