-- Requests: the stable "envelope" that groups together all versions
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  request_number bigint generated always as identity,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.requests enable row level security;

-- Request versions: one immutable snapshot per version, latest one may be a draft
create table public.request_versions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  version_number int not null,
  name text not null,
  budget numeric(12, 2) not null default 0,
  status text not null default 'draft' check (status in ('draft', 'locked')),
  based_on_version_id uuid references public.request_versions(id),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  locked_by uuid references public.profiles(id) on delete set null,
  locked_at timestamptz,
  last_edited_by uuid references public.profiles(id) on delete set null,
  last_edited_at timestamptz not null default now(),
  unique (request_id, version_number)
);

create index request_versions_request_id_idx on public.request_versions(request_id);

alter table public.request_versions enable row level security;

-- Once a version is locked it becomes immutable (except for the controlled
-- draft -> locked transition itself).
create or replace function public.prevent_locked_version_mutation()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'locked' then
    raise exception 'Заключена версия не може да бъде променяна.';
  end if;
  return new;
end;
$$;

create trigger request_versions_prevent_locked_mutation
  before update on public.request_versions
  for each row execute function public.prevent_locked_version_mutation();

-- Request items: belong to exactly one version. Snapshot fields make them
-- independent from later edits/deletes on the product catalog.
create table public.request_items (
  id uuid primary key default gen_random_uuid(),
  request_version_id uuid not null references public.request_versions(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_number int not null default 1,
  product_name text not null,
  brand text,
  category_name text,
  sku text,
  barcode text,
  size text,
  image_path text,
  quantity int not null default 1 check (quantity > 0),
  unit_price numeric(12, 2) not null default 0 check (unit_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index request_items_version_id_idx on public.request_items(request_version_id);

create trigger request_items_set_updated_at
  before update on public.request_items
  for each row execute function public.set_updated_at();

alter table public.request_items enable row level security;

-- Items may only be written while their parent version is still a draft.
create or replace function public.prevent_locked_item_mutation()
returns trigger
language plpgsql
as $$
declare
  v_status text;
begin
  select status into v_status from public.request_versions
    where id = coalesce(new.request_version_id, old.request_version_id);
  if v_status = 'locked' then
    raise exception 'Не може да се променят продукти в заключена версия.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger request_items_prevent_locked_mutation
  before insert or update or delete on public.request_items
  for each row execute function public.prevent_locked_item_mutation();

-- Keep "last edited by / at" on the version fresh whenever its items change.
create or replace function public.touch_version_last_edited()
returns trigger
language plpgsql
as $$
begin
  update public.request_versions
    set last_edited_by = auth.uid(), last_edited_at = now()
    where id = coalesce(new.request_version_id, old.request_version_id);
  return coalesce(new, old);
end;
$$;

create trigger request_items_touch_version
  after insert or update or delete on public.request_items
  for each row execute function public.touch_version_last_edited();

-- Recalculates the sequential product numbers for a version: each distinct
-- product gets one number, shared across all of its size variants.
create or replace function public.renumber_request_items(p_version_id uuid)
returns void
language plpgsql
as $$
begin
  with keyed as (
    select id, coalesce(product_id::text, sku, barcode, product_name) as grp_key, created_at
    from public.request_items
    where request_version_id = p_version_id
  ),
  grouped as (
    select grp_key, min(created_at) as first_added
    from keyed
    group by grp_key
  ),
  ordered as (
    select grp_key, row_number() over (order by first_added) as rn
    from grouped
  )
  update public.request_items ri
    set product_number = o.rn
    from keyed k
    join ordered o on o.grp_key = k.grp_key
    where ri.id = k.id and ri.product_number is distinct from o.rn;
end;
$$;

grant execute on function public.renumber_request_items(uuid) to authenticated;

-- Creates a new editable draft version by cloning the latest version's items.
create or replace function public.create_request_version(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev public.request_versions%rowtype;
  v_new_id uuid;
begin
  select * into v_prev from public.request_versions
    where request_id = p_request_id
    order by version_number desc
    limit 1
    for update;

  if v_prev.id is null then
    raise exception 'Заявката не съществува.';
  end if;

  if v_prev.status <> 'locked' then
    raise exception 'Само заключена версия може да бъде редактирана чрез нова версия.';
  end if;

  insert into public.request_versions (
    request_id, version_number, name, budget, status,
    based_on_version_id, created_by
  ) values (
    p_request_id, v_prev.version_number + 1, v_prev.name, v_prev.budget, 'draft',
    v_prev.id, auth.uid()
  ) returning id into v_new_id;

  insert into public.request_items (
    request_version_id, product_id, variant_id, product_number,
    product_name, brand, category_name, sku, barcode, size, image_path,
    quantity, unit_price
  )
  select
    v_new_id, product_id, variant_id, product_number,
    product_name, brand, category_name, sku, barcode, size, image_path,
    quantity, unit_price
  from public.request_items
  where request_version_id = v_prev.id;

  return v_new_id;
end;
$$;

grant execute on function public.create_request_version(uuid) to authenticated;

-- Locks a draft version.
create or replace function public.lock_request_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.request_versions
    set status = 'locked', locked_by = auth.uid(), locked_at = now()
    where id = p_version_id and status = 'draft';

  if not found then
    raise exception 'Версията вече е заключена или не съществува.';
  end if;
end;
$$;

grant execute on function public.lock_request_version(uuid) to authenticated;

-- Activity log: append-only audit trail.
create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid,
  request_id uuid references public.requests(id) on delete cascade,
  action text not null,
  field_name text,
  old_value text,
  new_value text,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index activity_log_request_id_idx on public.activity_log(request_id);
create index activity_log_entity_idx on public.activity_log(entity_type, entity_id);

alter table public.activity_log enable row level security;

-- Convenience overview: latest version + totals for each request.
create view public.request_overview
  with (security_invoker = true) as
select
  r.id as request_id,
  r.request_number,
  r.created_by,
  r.created_at,
  rv.id as current_version_id,
  rv.version_number,
  rv.name,
  rv.budget,
  rv.status,
  rv.created_by as version_created_by,
  rv.created_at as version_created_at,
  rv.locked_by,
  rv.locked_at,
  rv.last_edited_by,
  rv.last_edited_at,
  coalesce(sum(ri.quantity * ri.unit_price), 0) as total_value,
  count(distinct ri.product_number) as product_count
from public.requests r
join lateral (
  select * from public.request_versions v
  where v.request_id = r.id
  order by v.version_number desc
  limit 1
) rv on true
left join public.request_items ri on ri.request_version_id = rv.id
group by
  r.id, r.request_number, r.created_by, r.created_at,
  rv.id, rv.version_number, rv.name, rv.budget, rv.status,
  rv.created_by, rv.created_at, rv.locked_by, rv.locked_at,
  rv.last_edited_by, rv.last_edited_at;
