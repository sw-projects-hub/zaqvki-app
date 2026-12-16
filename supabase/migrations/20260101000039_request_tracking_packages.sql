-- Number of packages in a shipment (per tracking number).
alter table public.request_trackings
  add column packages integer not null default 1 check (packages > 0);
