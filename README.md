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
copy .env.example .env   # then fill it in
npm run dev
```

## What is here

| Path | Purpose |
|---|---|
| `src/ondc/crypto.js` | Signing, signature checks, subscription challenge |
| `src/ondc/registry.js` | Looks up a buyer app's public key in the ONDC registry |
| `src/ondc/protocol.js` | ACK/NACK, signature requirement, `on_*` replies |
| `src/app.js` | Routes: health, onboarding and the seller actions |
| `src/actions/index.js` | Business logic. **This is what to build next.** |

## What is not built yet

- Every seller action (`search`, `select`, `init`, `confirm`, `status`, `cancel`, `update`, `rating`, `support`) answers "not implemented".
- Checking message bodies against the TRV14 specification.
- Storage for catalogue, quotes and orders.
- Refusing a `message_id` that was already processed.
- Settlement and issue (IGM) flows.
- Request rate limiting and deployment.

## Before registering with ONDC

- Use this app's own subscriber id and keys, not the buyer app's.
- The registry lookup was tried against the pre-production registry, where `sellerpreprod.ticketsandguides.com` is SUBSCRIBED.
- Confirm that each buyer app's `bap_uri` is on its `bap_id` host. Replies to any other host are refused.
