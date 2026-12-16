grant execute on function public.is_admin() to authenticated, anon;

-- ============ profiles ============
create policy profiles_select_all on public.profiles
  for select to authenticated using (true);

create policy profiles_update_self_or_admin on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- ============ categories ============
create policy categories_select_all on public.categories
  for select to authenticated using (true);

create policy categories_write_admin on public.categories
  for insert to authenticated with check (public.is_admin());
create policy categories_update_admin on public.categories
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy categories_delete_admin on public.categories
  for delete to authenticated using (public.is_admin());

-- ============ products ============
create policy products_select_all on public.products
  for select to authenticated using (true);

create policy products_write_admin on public.products
  for insert to authenticated with check (public.is_admin());
create policy products_update_admin on public.products
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy products_delete_admin on public.products
  for delete to authenticated using (public.is_admin());

-- ============ product_variants ============
create policy product_variants_select_all on public.product_variants
  for select to authenticated using (true);

create policy product_variants_write_admin on public.product_variants
  for insert to authenticated with check (public.is_admin());
create policy product_variants_update_admin on public.product_variants
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy product_variants_delete_admin on public.product_variants
  for delete to authenticated using (public.is_admin());

-- ============ product_images ============
create policy product_images_select_all on public.product_images
  for select to authenticated using (true);

create policy product_images_write_admin on public.product_images
  for insert to authenticated with check (public.is_admin());
create policy product_images_update_admin on public.product_images
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy product_images_delete_admin on public.product_images
  for delete to authenticated using (public.is_admin());

-- ============ requests ============
create policy requests_select_all on public.requests
  for select to authenticated using (true);
create policy requests_insert_authenticated on public.requests
  for insert to authenticated with check (true);
create policy requests_delete_admin on public.requests
  for delete to authenticated using (public.is_admin());

-- ============ request_versions ============
create policy request_versions_select_all on public.request_versions
  for select to authenticated using (true);
create policy request_versions_insert_authenticated on public.request_versions
  for insert to authenticated with check (true);
create policy request_versions_update_authenticated on public.request_versions
  for update to authenticated using (true) with check (true);
create policy request_versions_delete_admin on public.request_versions
  for delete to authenticated using (public.is_admin());

-- ============ request_items ============
create policy request_items_select_all on public.request_items
  for select to authenticated using (true);
create policy request_items_insert_authenticated on public.request_items
  for insert to authenticated with check (true);
create policy request_items_update_authenticated on public.request_items
  for update to authenticated using (true) with check (true);
create policy request_items_delete_authenticated on public.request_items
  for delete to authenticated using (true);

-- ============ activity_log ============
create policy activity_log_select_all on public.activity_log
  for select to authenticated using (true);
create policy activity_log_insert_authenticated on public.activity_log
  for insert to authenticated with check (actor_id = auth.uid());
