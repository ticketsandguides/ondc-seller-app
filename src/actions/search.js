const { fetchListings } = require("../catalog/source");
const { buildCatalog } = require("../catalog/build");

/** null (nothing to offer) means no on_search is sent */
const createSearch = (config, tag, fetchListingsImpl = fetchListings) => async ({ message }) => {
  const [listings, sellable] = await Promise.all([fetchListingsImpl(config), tag.sellableListingIds()]);
  const catalog = buildCatalog(listings.filter((listing) => sellable.has(listing.id)), message?.intent, config);
  return catalog ? { message: { catalog } } : null;
};

module.exports = { createSearch };
