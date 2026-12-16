-- Depends on columns we're about to change; recreated in the next migration.
drop view if exists public.product_catalog;

-- ============================================================
-- Product-level pricing (one price per product, not per variant)
-- ============================================================
alter table public.products add column purchase_price numeric(12, 2);

-- Carry forward whatever price a variant already had before we collapse
-- pricing up to the product.
update public.products p
set purchase_price = sub.purchase_price
from (
  select distinct on (product_id) product_id, purchase_price
  from public.product_variants
  where purchase_price is not null
  order by product_id, created_at
) sub
where sub.product_id = p.id;

alter table public.product_variants drop column purchase_price;

-- Manually-created products may add several size variants up front without
-- typing a SKU/barcode for each one yet (those can be filled in later via
-- the edit screen), so this per-variant requirement no longer holds.
alter table public.product_variants drop constraint variant_sku_or_barcode_required;

-- ============================================================
-- Price history
-- ============================================================
create table public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  purchase_price numeric(12, 2) not null,
  source text not null default 'manual' check (source in ('manual', 'request_item')),
  request_id uuid references public.requests(id) on delete set null,
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index product_price_history_product_id_idx on public.product_price_history(product_id, created_at);

alter table public.product_price_history enable row level security;

create policy product_price_history_select_all on public.product_price_history
  for select to authenticated using (true);
create policy product_price_history_insert_admin on public.product_price_history
  for insert to authenticated with check (public.is_admin());

-- ============================================================
-- Tag-driven automatic categories (Shopify "smart collection" style)
-- ============================================================
alter table public.products add column tags text[] not null default '{}';
create index products_tags_idx on public.products using gin (tags);

alter table public.products drop column category_id;

alter table public.categories add column tag_rules text[] not null default '{}';

delete from public.categories;

insert into public.categories (name, tag_rules) values
  ('Тениски', array['c_tshirts']),
  ('Шорти и бански', array['c_shorts', 'c_swimwear']),
  ('Летни комплекти', array['c_summersets']),
  ('Всички комплекти', array['c_sets', 'c_summersets', 'c_tracksuits']),
  ('Колани', array['c_belts']),
  ('Ризи', array['c_shirts']),
  ('Мъжки чантички', array['c_mensbags']),
  ('Чанти през рамо', array['c_crossbodybags']),
  ('Шапки идиотки', array['c_buckethats']),
  ('Всички шапки', array['c_hats', 'c_caps', 'c_beanies', 'c_buckethats']),
  ('Клъчове и несесери', array['c_clutches', 'c_pouches']),
  ('Раници', array['c_backpacks']),
  ('Портмонета и кардхолдъри', array['c_wallets', 'c_cardholders']),
  ('Дамски чанти', array['c_womenbags']),
  ('Шапки с козирка', array['c_caps']),
  ('Худита', array['c_hoodies']),
  ('Блузи с дълъг ръкав', array['c_sweatshirts']),
  ('Комплекти', array['c_tracksuits']),
  ('Детски дрехи', array['c_kids']),
  ('Сакове', array['c_dufflebags']),
  ('Обувки', array['c_shoes']),
  ('Мъжки боксерки', array['c_menboxers']),
  ('Карго панталони', array['c_cargopants']),
  ('Потници', array['c_tanktops']),
  ('Поло тениски', array['c_poloshirts']),
  ('Якета', array['c_jackets']),
  ('Дънкови якета', array['c_denimjackets']),
  ('Чорапи', array['c_socks']),
  ('Дънки', array['c_jeans']),
  ('Бизнес чанти', array['c_briefcases']),
  ('Зимни шапки', array['c_beanies']);

-- ============================================================
-- Requests trash (soft delete)
-- ============================================================
alter table public.requests add column deleted_at timestamptz;
alter table public.requests add column deleted_by uuid references public.profiles(id) on delete set null;

-- ============================================================
-- "New" flag on a request line (auto-set when the product was just
-- created from within the Add Product flow)
-- ============================================================
alter table public.request_items add column is_new boolean not null default false;
