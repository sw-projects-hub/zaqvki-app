-- Per-category shipping dimensions/weight, used to auto-fill the "Warehouse
-- - Create New Products" export (length/width/height/weight columns) instead
-- of typing them per product every time.
alter table public.categories
  add column length_cm numeric,
  add column width_cm numeric,
  add column height_cm numeric,
  add column weight_kg numeric;
