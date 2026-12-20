/** The signing public key of another network participant, from the ONDC registry, remembered for an hour. */
const { authorizationHeader } = require("./crypto");

const cache = new Map();
const HOUR = 60 * 60 * 1000;

function createLookup(config, fetchImpl = fetch) {
  return async function lookup(subscriberId, uniqueKeyId) {
    const key = `${subscriberId}|${uniqueKeyId}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.publicKey;

    const body = JSON.stringify({ subscriber_id: subscriberId, ukId: uniqueKeyId, country: config.country, domain: config.domain });
    const response = await fetchImpl(config.lookupUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authorizationHeader(body, config) },
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`registry lookup answered ${response.status}`);
    const entry = [].concat(await response.json()).find((e) => e && e.subscriber_id === subscriberId && (e.ukId || e.unique_key_id) === uniqueKeyId);
    if (!entry || !entry.signing_public_key) return null;
    cache.set(key, { publicKey: entry.signing_public_key, until: Date.now() + HOUR });
    return entry.signing_public_key;
  };
}

module.exports = { createLookup };
