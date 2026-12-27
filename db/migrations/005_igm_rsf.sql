-- Issues and grievances (IGM 2.0.0). One row per complaint a buyer app raises about an order; its history is kept in issue_actions.
CREATE TABLE issues (
    issue_id                  text PRIMARY KEY,
    transaction_id            uuid        NOT NULL REFERENCES buyer_transactions (transaction_id),
    order_id                  text        REFERENCES orders (order_id),
    issue_status              text        NOT NULL CHECK (issue_status IN ('OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED')),
    issue_level               text        NOT NULL DEFAULT 'ISSUE' CHECK (issue_level IN ('ISSUE', 'GRIEVANCE')),
    category_code             text,
    short_desc                text,
    long_desc                 text,
    complainant_id            text,
    source_id                 text,
    expected_response_time    text,
    expected_resolution_time  text,
    last_action_id            text,
    actors                    jsonb       NOT NULL DEFAULT '[]',
    refs                      jsonb       NOT NULL DEFAULT '[]',
    created_at                timestamptz NOT NULL DEFAULT now(),
    updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX issues_by_order ON issues (order_id);
CREATE INDEX issues_by_status ON issues (issue_status, updated_at);

CREATE TABLE issue_actions (
    issue_id     text        NOT NULL REFERENCES issues (issue_id),
    action_id    text        NOT NULL,
    action_code  text        NOT NULL CHECK (action_code IN ('OPEN', 'PROCESSING', 'CLOSED', 'CASCADED', 'INFO_REQUESTED', 'INFO_PROCESSING', 'INFO_PROVIDED',
                                                              'INFO_NOT_AVAILABLE', 'RESOLUTION_PROPOSED', 'RESOLUTION_FORWARDED', 'RESOLUTION_PROCESSING',
                                                              'RESOLUTION_CASCADED', 'RESOLUTION_ACCEPTED', 'RESOLUTION_REJECTED', 'RESOLVED', 'ESCALATED')),
    action_name  text,
    short_desc   text,
    ref_id       text,
    ref_type     text,
    action_by    text,
    details      jsonb       NOT NULL DEFAULT '{}',
    acted_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, action_id)
);

CREATE TABLE issue_resolutions (
    issue_id         text        NOT NULL REFERENCES issues (issue_id),
    resolution_id    text        NOT NULL,
    resolution_code  text        NOT NULL,
    ref_id           text,
    short_desc       text,
    proposed_by      text,
    refund_amount    numeric(12,2) CHECK (refund_amount >= 0),
    details          jsonb       NOT NULL DEFAULT '{}',
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, resolution_id)
);

-- Reconciliation and settlement (RSF 2.1.0). What TAG has been paid for an order, as TAG's finance records it.
CREATE TABLE settlement_receipts (
    settlement_id     text PRIMARY KEY,
    order_id          text          NOT NULL REFERENCES orders (order_id),
    receipt_status    text          NOT NULL CHECK (receipt_status IN ('SETTLED', 'PENDING', 'TO_BE_INITIATED')),
    amount            numeric(12,2) CHECK (amount >= 0),
    settlement_ref_no text,
    updated_at        timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX settlement_receipts_by_order ON settlement_receipts (order_id);

-- The outcome of each reconciliation of an order with the buyer app that collected the money, whoever started it.
CREATE TABLE reconciliations (
    reconciliation_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_id     uuid        NOT NULL REFERENCES buyer_transactions (transaction_id),
    message_id         uuid        NOT NULL,
    order_id           text        NOT NULL REFERENCES orders (order_id),
    started_by         text        NOT NULL CHECK (started_by IN ('COLLECTOR', 'RECEIVER')),
    recon_accord       boolean     NOT NULL,
    due_date           date,
    differences        jsonb       NOT NULL DEFAULT '{}',
    reconciled_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (message_id, order_id)
);
CREATE INDEX reconciliations_by_order ON reconciliations (order_id);
