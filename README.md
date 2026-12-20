# TAG ONDC seller app

A seller app (BPP) for the ONDC network, domain `ONDC:TRV14`. Node 18 or later.

## References

- [ONDC TRV14 2.0.0 specification](https://ondc-official.github.io/mobility-specification/?branch=release-TRV14-2.0.0), flow "Unreserved Entry Pass - Purchase Journey (Culture-Heritage)". Example requests and replies are in the `release-TRV14-2.0.0` branch of github.com/ondc-official/mobility-specification, under `api/components/examples/unreserved-entry-pass`.
- [ONDC network transaction specifications](https://ondc-official.github.io/ONDC-NTS-Specifications/)

## Start

```
npm install
npm test
npm run keys        # prints a new key set
npm run migrate     # creates or updates the tables
copy .env.example .env   # then fill it in
npm run dev
```

## Structure

| Path | Holds |
|---|---|
| `src/ondc/` | The network protocol: signing, registry lookup, ACK/NACK, `on_*` replies |
| `src/http/` | Routes only: onboarding and the seller actions |
| `src/actions/` | One handler per ONDC action |
| `src/catalog/` | Turning TAG listings into an ONDC catalogue |
| `src/orders/` | Pricing rules, with no database or network |
| `src/repositories/` | All SQL |
| `src/db/`, `db/migrations/` | Connection, migration runner, schema |

## Conventions

- Dependencies point one way: `http` → `actions` → `orders`/`catalog` and `repositories`. SQL appears only in `repositories`.
- Business rules stay pure so they can be tested without a network or a database.
- A schema change is a new numbered file in `db/migrations`. An applied file is never edited.
- Names say what they hold: tables are plural nouns, keys are `<thing>_id`, times end in `_at` or `_until`, money columns end in `_amount` or `_price`.
- A table is added with the feature that needs it, not before.

## Data model

| Table | One row is |
|---|---|
| `buyer_transactions` | One purchase conversation with a buyer app (`transaction_id`) |
| `network_messages` | One message received or sent, with its payload and delivery result |
| `quotes` | The price offered for a selection |
| `quote_lines` | One ticket type in a quote |
| `schema_migrations` | One applied migration |

## Status

- `search` and `select` work. `init`, `confirm`, `status`, `cancel`, `update`, `rating` and `support` answer "not implemented".
- `select` does not check remaining places, days or sessions, and offers no add-ons.
- Messages are kept without a time limit. Set a retention period before `init`, which carries the buyer's personal details.
- No request rate limiting yet.

## Before going live

- Use this app's own subscriber id and keys, not the buyer app's.
- The registry lookup was tried against the pre-production registry, where `sellerpreprod.ticketsandguides.com` is SUBSCRIBED.
- Confirm that each buyer app's `bap_uri` is on its `bap_id` host. Replies to any other host are refused.
