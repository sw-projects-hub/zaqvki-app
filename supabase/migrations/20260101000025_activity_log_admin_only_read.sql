-- The new "Лог на заявката" viewer is admin-only in the UI, but the table's
-- RLS policy let any authenticated user read the whole activity log via a
-- direct query. Lock reads down to admins to match the UI restriction.
drop policy if exists "activity_log_select_all" on public.activity_log;

create policy "activity_log_select_admin" on public.activity_log
  for select to authenticated
  using (public.is_admin());
