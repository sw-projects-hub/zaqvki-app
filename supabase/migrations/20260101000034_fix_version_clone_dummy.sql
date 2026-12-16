-- Same bug class as 20260101000028: create_request_version() clones
-- request_items with an explicit column list that predates is_dummy, so
-- editing a locked version into a new draft would silently turn every dummy
-- placeholder into a normal-looking item (and it would happily accept a
-- "replace with real product" a second time, corrupting real product data).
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
    quantity, unit_price, is_new, warehouse_id, warehouse_name, is_dummy, created_at
  )
  select
    v_new_id, ri.product_id, ri.variant_id, ri.product_number,
    ri.product_name, ri.brand, ri.category_name, ri.sku, ri.barcode, ri.size, ri.image_path,
    ri.quantity, ri.unit_price, ri.is_new, ri.warehouse_id, ri.warehouse_name, ri.is_dummy,
    v_base + (ri.product_number * interval '1 second')
  from public.request_items ri
  where ri.request_version_id = v_prev.id;

  return v_new_id;
end;
$$;
