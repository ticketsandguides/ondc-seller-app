-- Who cancelled: the buyer (the default, every buyer-app cancellation) or TAG itself (for example a closed venue).
ALTER TABLE order_cancellations ADD COLUMN cancelled_by text NOT NULL DEFAULT 'CONSUMER' CHECK (cancelled_by IN ('CONSUMER', 'PROVIDER'));
