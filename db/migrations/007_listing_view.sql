-- What a buyer app is shown about the listing (the place, its picture, whether it is an event or an experience) is kept with the quote and the order,
-- so every later reply (on_confirm, on_status, on_cancel...) can describe the visit the same way as the offer did.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS listing_view jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS listing_view jsonb;
