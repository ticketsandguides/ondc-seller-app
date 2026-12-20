-- A confirmed purchase. One per buyer transaction. It copies what it was sold at, so later price changes never alter it.
CREATE TABLE orders (
    order_id                text PRIMARY KEY,
    transaction_id          uuid          NOT NULL UNIQUE REFERENCES buyer_transactions (transaction_id),
    quote_id                uuid          NOT NULL REFERENCES quotes (quote_id),
    order_status            text          NOT NULL DEFAULT 'ACTIVE' CHECK (order_status IN ('ACTIVE', 'CANCELLED')),
    visit_date              date,
    entry_code              text          NOT NULL UNIQUE,
    billing_name            text          NOT NULL,
    billing_email           text,
    billing_phone           text,
    buyer_payment_reference text          NOT NULL,
    currency                char(3)       NOT NULL DEFAULT 'INR',
    paid_amount             numeric(12,2) NOT NULL CHECK (paid_amount >= 0),
    buyer_app_terms         jsonb,
    created_at              timestamptz   NOT NULL DEFAULT now(),
    updated_at              timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE order_lines (
    order_line_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id            text          NOT NULL REFERENCES orders (order_id),
    catalog_item_id     text          NOT NULL,
    tag_listing_id      integer       NOT NULL,
    listing_title       text          NOT NULL,
    ticket_type         text          NOT NULL CHECK (ticket_type IN ('ADULT', 'CHILD')),
    quantity            integer       NOT NULL CHECK (quantity > 0),
    cancelled_quantity  integer       NOT NULL DEFAULT 0 CHECK (cancelled_quantity BETWEEN 0 AND quantity),
    unit_price          numeric(12,2) NOT NULL,
    UNIQUE (order_id, catalog_item_id)
);

-- Each cancellation that was carried out (all of an order, or some of its tickets).
CREATE TABLE order_cancellations (
    cancellation_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id                text          NOT NULL REFERENCES orders (order_id),
    cancellation_reason_id  text,
    refund_amount           numeric(12,2) NOT NULL CHECK (refund_amount >= 0),
    fee_amount              numeric(12,2) NOT NULL CHECK (fee_amount >= 0),
    cancelled_at            timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX order_cancellations_by_order ON order_cancellations (order_id);

CREATE TABLE order_ratings (
    order_id         text         NOT NULL REFERENCES orders (order_id),
    rating_category  text         NOT NULL,
    rated_id         text         NOT NULL,
    rating_value     numeric(2,1) NOT NULL CHECK (rating_value BETWEEN 1 AND 5),
    rated_at         timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, rating_category, rated_id)
);
