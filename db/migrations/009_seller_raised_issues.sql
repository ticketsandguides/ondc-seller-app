-- A complaint can be raised by the buyer app (about an order, to us) or by us (about a buyer app, to it).
ALTER TABLE issues ADD COLUMN raised_by text NOT NULL DEFAULT 'BUYER' CHECK (raised_by IN ('BUYER', 'SELLER'));
