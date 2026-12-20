const { fetchListings } = require("../catalog/source");
const { buildCatalog } = require("../catalog/build");

/** null (nothing to offer) means no on_search is sent */
const createSearch = (config, fetchListingsImpl = fetchListings) => async ({ message }) => {
  const catalog = buildCatalog(await fetchListingsImpl(config), message?.intent, config);
  return catalog ? { message: { catalog } } : null;
};

module.exports = { createSearch };
