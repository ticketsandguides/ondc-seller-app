-- The booking TAG made for the order: its ticket is what the gate scans.
ALTER TABLE orders ADD COLUMN tag_booking_id text UNIQUE;

-- The listing's name as quoted, so the order carries it without asking TAG again.
ALTER TABLE quote_lines ADD COLUMN listing_title text NOT NULL DEFAULT '';
