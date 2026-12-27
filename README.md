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
| `src/actions/` | One handler per ONDC action (including `issue`, `issue_status`, `recon`, `on_recon`) |
| `src/igm/`, `src/rsf/` | Complaint (IGM 2.0.0) and reconciliation (RSF 2.1.0) rules, with no database or network |
| `src/operations/` | What TAG staff do about complaints and settlements, then tell the buyer app |
| `src/catalog/` | Turning TAG listings into an ONDC catalogue |
| `src/orders/` | Pricing rules, with no database or network |
| `src/repositories/` | All SQL |
| `src/tag/` | The client of TAG's private seller API |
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
| `orders` | A confirmed purchase |
| `order_lines` | One ticket type in an order, with how many were cancelled |
| `order_cancellations` | One cancellation carried out, with refund and charge |
| `order_ratings` | One rating of an order |
| `issues`, `issue_actions`, `issue_resolutions` | A complaint, each step taken on it, and each resolution offered |
| `settlement_receipts` | Money TAG has recorded as received for an order, by settlement id |
| `reconciliations` | The outcome of one reconciliation of an order, whoever started it |
| `schema_migrations` | One applied migration |

## TAG

Listings are read from TAG's public API. Price, availability, booking and cancellation go through TAG's private seller API (`routes/sellerChannel.js` in the backend), with the key in `SELLER_CHANNEL_KEY`; the backend needs the same value. A confirmed order is a real TAG booking: its tickets count as sold and the gate check-in accepts its QR code.

- Listings that need a time slot or a session are not offered: an entry pass has no way to choose one.
- TAG sells its own experiences and events, not monument or museum tickets: experiences are catalogued as `EXPERIENCE`, events as `EVENTS_WORKSHOPS`. A search for any other category (`CULTURE_HERITAGE`, `MONUMENT_HISTORICAL_SITE`, `MUSEUM_GALLERIES`) gets no reply.
- One order holds the tickets of one listing.
- No payout record is made for these bookings, because TAG has not received the money. Curators are paid by hand until ONDC settlement is built.

## Order rules

- Any registered buyer app may order, as ONDC expects. `APPROVED_BUYER_APPS` can limit `confirm` to named ones: TAG is not paid until settlement, which is not built.
- `confirm` needs an unexpired quote for the same tickets and a payment the buyer app states as PAID, equal to the quote to the paisa. One order per transaction.
- Cancellation follows the website: full refund more than 7 days before the visit day, half down to 72 hours, nothing after; closed once the day starts.
- `cancel` cancels every remaining ticket; `update` cancels some. `SOFT_CANCEL` only quotes the charge.
- An order is readable and changeable only by the buyer app that placed it.

## Not done yet

- The buyer app collects the money and pays any refund. Complaints (IGM 2.0.0: `issue`, `issue_status`) and reconciliation (RSF 2.1.0: `recon`, `on_recon`) are built; the RSF `settle` and `report` actions are not active in the 2.1.0 draft and are not built.
- Complaints and settlements are handled by staff through `/staff/*` (set `STAFF_API_KEY`, at least 32 characters; send it as `x-staff-key`; the routes do not exist without it): list and read issues, `request-info`, `propose-resolutions`, `resolve`, record a `settlement-receipts` entry, start a recon for an order, read its reconciliations. A refund resolution is recorded and sent to the buyer app; the money itself is still paid by the buyer app.
- A SETTLED settlement is agreed in a recon only when a receipt for it has been recorded here.
- No add-ons, stays or transport.
- A booking made by a `confirm` that then fails to be saved here stays in TAG until the buyer app confirms again.
- `track` answers NACK: an entry pass has nothing to track.

## Before going live

- Use this app's own subscriber id and keys, not the buyer app's.
- The registry lookup was tried against the pre-production registry, where `sellerpreprod.ticketsandguides.com` is SUBSCRIBED.
- Confirm that each buyer app's `bap_uri` is on its `bap_id` host. Replies to any other host are refused.
