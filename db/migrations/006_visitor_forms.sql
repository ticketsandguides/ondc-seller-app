-- The visitor-details form a buyer app shows before it books (ONDC xinput). A submission is kept until the order it was made for is confirmed.
CREATE TABLE visitor_form_submissions (
    submission_id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    form_id          text        NOT NULL,
    visitor_name     text        NOT NULL,
    visitor_age      integer     NOT NULL CHECK (visitor_age BETWEEN 1 AND 120),
    visitor_gender   text        NOT NULL,
    visitor_email    text        NOT NULL,
    visitor_phone    text        NOT NULL,
    buyer_app_id     text,
    transaction_id   uuid,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX visitor_form_submissions_transaction ON visitor_form_submissions (transaction_id, buyer_app_id) WHERE transaction_id IS NOT NULL;
CREATE INDEX visitor_form_submissions_created ON visitor_form_submissions (created_at);
