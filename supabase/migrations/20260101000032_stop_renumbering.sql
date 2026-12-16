-- Product numbers are now assigned once (when a product is first added,
-- continuing from the version's current max) and never recomputed again.
-- Deleting product #49 out of 48/49/50 now leaves 48/50, instead of every
-- later item shifting down to close the gap. New product_number values are
-- assigned directly in mergeItemsIntoVersion() (src/app/(app)/requests/actions.ts)
-- instead of via this renumbering pass, so it's no longer called from
-- anywhere and can be dropped.
drop function if exists public.renumber_request_items(uuid);
