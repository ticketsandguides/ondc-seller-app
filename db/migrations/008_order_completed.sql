-- An order is COMPLETED once its entry ticket has been claimed at the gate.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_order_status_check CHECK (order_status IN ('ACTIVE', 'COMPLETED', 'CANCELLED'));
