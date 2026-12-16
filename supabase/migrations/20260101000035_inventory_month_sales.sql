-- Month-to-date sales for a SKU, read from the warehouse export's
-- "Опаковано к-во" + "За опаковане" columns (both typically negative, e.g.
-- -2 and -1 => -3). Stored as the already-summed figure per upload row.
alter table public.inventory_upload_items
  add column month_sales integer not null default 0;
