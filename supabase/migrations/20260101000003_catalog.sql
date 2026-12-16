-- Categories
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

alter table public.categories enable row level security;

-- Products (parent identity: name, brand, category, note)
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  category_id uuid references public.categories(id) on delete set null,
  note text,
  source text not null default 'manual' check (source in ('manual', 'import')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_category_id_idx on public.products(category_id);
create index products_name_idx on public.products using gin (to_tsvector('simple', name));

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

alter table public.products enable row level security;

-- Product variants (size / sku / barcode / purchase price)
-- Every product has at least one variant row, even when it has no size options.
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text,
  sku text,
  barcode text,
  purchase_price numeric(12, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint variant_sku_or_barcode_required check (sku is not null or barcode is not null)
);

create unique index product_variants_sku_unique on public.product_variants (lower(sku)) where sku is not null;
create unique index product_variants_barcode_unique on public.product_variants (lower(barcode)) where barcode is not null;
create index product_variants_product_id_idx on public.product_variants(product_id);

create trigger product_variants_set_updated_at
  before update on public.product_variants
  for each row execute function public.set_updated_at();

alter table public.product_variants enable row level security;

-- Product images (a product must have at least one to be usable in a request)
create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  is_primary boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index product_images_product_id_idx on public.product_images(product_id);

alter table public.product_images enable row level security;
