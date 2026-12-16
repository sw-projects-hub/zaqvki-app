-- Editing a purchase price on a request item is meant to update the product
-- globally, for both roles (per the app's business rules) -- but direct
-- product writes are otherwise admin-only. This narrow, controlled RPC is the
-- sanctioned bypass, matching the pattern used for locking/versioning.
create or replace function public.sync_product_price_from_request(
  p_product_id uuid,
  p_price numeric,
  p_request_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.products set purchase_price = p_price where id = p_product_id;

  insert into public.product_price_history (product_id, purchase_price, source, request_id, changed_by)
  values (p_product_id, p_price, 'request_item', p_request_id, auth.uid());
end;
$$;

grant execute on function public.sync_product_price_from_request(uuid, numeric, uuid) to authenticated;
