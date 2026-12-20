/** TAG's published listings, read from the TAG backend's public API (no database access). */
async function fetchListings(config, fetchImpl = fetch) {
  const read = async (kind) => {
    const response = await fetchImpl(`${config.catalogApiUrl}/${kind}`, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`listing API /${kind} answered ${response.status}`);
    return response.json();
  };
  return (await Promise.all(["experiences", "events"].map(read))).flat();
}

module.exports = { fetchListings };
