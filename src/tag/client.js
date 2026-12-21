/**
 * TAG's private seller API (the backend's routes/sellerChannel.js): what may be sold, what it costs, and the booking itself.
 * A refusal comes back as { ok: false, reason }; anything else that goes wrong throws.
 */
function createTagClient(config, fetchImpl = fetch) {
  const call = async (method, path, body) => {
    const response = await fetchImpl(`${config.catalogApiUrl}/seller-channel${path}`, {
      method,
      headers: { "X-Channel-Key": config.channelKey, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok && response.status !== 409) throw new Error(`TAG seller API ${path} answered ${response.status}`);
    return response.json();
  };
  return {
    sellableListingIds: async () => new Set((await call("GET", "/listings")).listingIds),
    /** { [listingId]: ["YYYY-MM-DD", ...] }: the days each listing can be booked on, from one day to another */
    openDays: async (from, to) => (await call("POST", "/open-days", { from, to })).days,
    quote: (selection) => call("POST", "/quote", selection),
    book: (booking) => call("POST", "/bookings", booking),
    reduce: (orderId, remaining) => call("POST", `/bookings/${encodeURIComponent(orderId)}/reduce`, { remaining }),
  };
}

module.exports = { createTagClient };
