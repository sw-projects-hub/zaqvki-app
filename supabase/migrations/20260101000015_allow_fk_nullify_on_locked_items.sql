-- request_items.product_id / variant_id use "on delete set null", so deleting
-- a product (or a variant) fires an UPDATE on every request_item that
-- referenced it -- including items that live in locked request versions.
-- Two separate guards were catching that internal, non-user-initiated
-- update and aborting the whole delete:
--   1. prevent_locked_item_mutation() on request_items itself.
--   2. touch_version_last_edited() then tries to bump the parent version's
--      last_edited_by/at, which prevent_locked_version_mutation() blocks
--      because the version is locked.
-- This defeats the app's core snapshot design: deleting a product must
-- never fail just because it once appeared in a locked request (the
-- snapshot columns like product_name/sku/barcode/image_path already keep
-- the item fully displayable on its own, independent of product_id).
--
-- Fix: a shared helper tells apart a real edit from the FK's own
-- nullify-only update, and both guards skip their check for it.
create or replace function public.request_item_is_fk_nullify_only(
  p_old public.request_items,
  p_new public.request_items
)
returns boolean
language plpgsql
as $$
declare
  v_product_nulled boolean := p_old.product_id is not null and p_new.product_id is null;
  v_variant_nulled boolean := p_old.variant_id is not null and p_new.variant_id is null;
begin
  return (v_product_nulled or v_variant_nulled)
    and p_new.request_version_id = p_old.request_version_id
    and p_new.product_number = p_old.product_number
    and p_new.product_name = p_old.product_name
    and p_new.brand is not distinct from p_old.brand
    and p_new.category_name is not distinct from p_old.category_name
    and p_new.sku is not distinct from p_old.sku
    and p_new.barcode is not distinct from p_old.barcode
    and p_new.size is not distinct from p_old.size
    and p_new.image_path is not distinct from p_old.image_path
    and p_new.quantity = p_old.quantity
    and p_new.unit_price = p_old.unit_price
    and (p_new.product_id is not distinct from p_old.product_id or v_product_nulled)
    and (p_new.variant_id is not distinct from p_old.variant_id or v_variant_nulled);
end;
$$;

create or replace function public.prevent_locked_item_mutation()
returns trigger
language plpgsql
as $$
declare
  v_status text;
begin
  if tg_op = 'UPDATE' and public.request_item_is_fk_nullify_only(old, new) then
    return new;
  end if;

  select status into v_status from public.request_versions
    where id = coalesce(new.request_version_id, old.request_version_id);
  if v_status = 'locked' then
    raise exception 'Не може да се променят продукти в заключена версия.';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.touch_version_last_edited()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and public.request_item_is_fk_nullify_only(old, new) then
    return new;
  end if;

  update public.request_versions
    set last_edited_by = auth.uid(), last_edited_at = now()
    where id = coalesce(new.request_version_id, old.request_version_id);
  return coalesce(new, old);
end;
$$;
