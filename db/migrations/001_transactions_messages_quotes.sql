-- One conversation with a buyer app: every message of a purchase carries the same transaction_id.
CREATE TABLE buyer_transactions (
    transaction_id      uuid PRIMARY KEY,
    buyer_app_id        text        NOT NULL,
    buyer_app_uri       text        NOT NULL,
    city_code           text,
    started_at          timestamptz NOT NULL DEFAULT now(),
    last_activity_at    timestamptz NOT NULL DEFAULT now()
);

-- Every message received from or sent to a buyer app: the audit trail, and how a repeated request is recognised.
CREATE TABLE network_messages (
    network_message_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_id      uuid        NOT NULL REFERENCES buyer_transactions (transaction_id),
    message_id          uuid        NOT NULL,
    action              text        NOT NULL,
    direction           text        NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    delivery_status     text        NOT NULL CHECK (delivery_status IN ('RECEIVED', 'SENT', 'FAILED')),
    failure_reason      text,
    payload             jsonb       NOT NULL,
    recorded_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (transaction_id, message_id, action, direction)
);

-- The price offered in reply to a select. It holds until valid_until.
CREATE TABLE quotes (
    quote_id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id      uuid          NOT NULL REFERENCES buyer_transactions (transaction_id),
    message_id          uuid          NOT NULL,
    visit_date          date,
    currency            char(3)       NOT NULL DEFAULT 'INR',
    total_amount        numeric(12,2) NOT NULL CHECK (total_amount >= 0),
    valid_until         timestamptz   NOT NULL,
    created_at          timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX quotes_by_transaction ON quotes (transaction_id, created_at DESC);

CREATE TABLE quote_lines (
    quote_line_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    quote_id            uuid          NOT NULL REFERENCES quotes (quote_id) ON DELETE CASCADE,
    catalog_item_id     text          NOT NULL,
    tag_listing_id      integer       NOT NULL,
    ticket_type         text          NOT NULL CHECK (ticket_type IN ('ADULT', 'CHILD')),
    quantity            integer       NOT NULL CHECK (quantity > 0),
    unit_price          numeric(12,2) NOT NULL,
    line_amount         numeric(12,2) NOT NULL,
    UNIQUE (quote_id, catalog_item_id)
);
