-- Selling price (to the end customer, in EUR) is a separate concept from
-- purchase_price (what we pay, in USD) -- optional per product, same
-- granularity as purchase_price (per product, not per size/variant).
alter table public.products add column sale_price_eur numeric(12,2);

-- Recommended minimum selling price per category (EUR), shown as a hint
-- next to a product's selling price so it's never priced below what the
-- category is worth.
alter table public.categories add column min_sale_price_eur numeric(12,2);
