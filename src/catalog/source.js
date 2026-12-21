/** TAG's published listings, read from the TAG backend's public API (no database access). */
async function fetchListings(config, fetchImpl = fetch) {
  const read = async (kind) => {
    const response = await fetchImpl(`${config.catalogApiUrl}/${kind}`, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`listing API /${kind} answered ${response.status}`);
    return response.json();
  };
  // each listing says which of the two it is: that decides its ONDC category
  return (await Promise.all(["experiences", "events"].map(async (kind) => (await read(kind)).map((listing) => ({ ...listing, kind }))))).flat();
}

module.exports = { fetchListings };
