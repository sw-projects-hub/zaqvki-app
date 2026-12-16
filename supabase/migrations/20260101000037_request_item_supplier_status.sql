-- Manual "does the supplier have it?" mark on each request line:
--   ok   = they have it (as requested)
--   diff = they have a different amount (supplier_qty = what they have, optional)
--   none = they don't have it
-- null = not marked yet. Carried over when a locked version is edited into a
-- new draft (create_request_version copies columns explicitly, so it has to
-- be told about the new ones).
alter table public.request_items
  add column supplier_status text check (supplier_status in ('ok', 'diff', 'none')),
  add column supplier_qty integer check (supplier_qty is null or supplier_qty >= 0);

create or replace function public.create_request_version(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_prev public.request_versions%rowtype;
  v_new_id uuid;
  v_base timestamptz := now() - interval '1 hour';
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
    quantity, unit_price, is_new, warehouse_id, warehouse_name, is_dummy,
    supplier_status, supplier_qty, created_at
  )
  select
    v_new_id, ri.product_id, ri.variant_id, ri.product_number,
    ri.product_name, ri.brand, ri.category_name, ri.sku, ri.barcode, ri.size, ri.image_path,
    ri.quantity, ri.unit_price, ri.is_new, ri.warehouse_id, ri.warehouse_name, ri.is_dummy,
    ri.supplier_status, ri.supplier_qty,
    v_base + (ri.product_number * interval '1 second')
  from public.request_items ri
  where ri.request_version_id = v_prev.id;

  return v_new_id;
end;
$$;
