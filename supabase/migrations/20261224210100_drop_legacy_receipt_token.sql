-- Run ONLY after the new front end (order number + mobile) is live.
--
-- Until this runs, the legacy one-argument get_receipt_upload_token(text)
-- still hands the receipt token to anyone with an order number.

drop function if exists public.get_receipt_upload_token(text);
