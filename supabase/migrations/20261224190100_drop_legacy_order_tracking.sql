-- Run ONLY after the new front end (order number + mobile) is live.
--
-- Until this runs, the legacy one-argument get_order_tracking(text) still
-- lets anyone holding an order number read that order, so the lock is not
-- complete. The new site never calls the one-argument version.

drop function if exists public.get_order_tracking(text);
