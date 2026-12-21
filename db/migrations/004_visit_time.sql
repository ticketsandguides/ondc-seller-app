-- The start time the buyer chose, for listings that have start times (India time; empty when the listing has none).
ALTER TABLE quotes ADD COLUMN visit_time time;
ALTER TABLE orders ADD COLUMN visit_time time;
