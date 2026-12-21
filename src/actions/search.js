const { fetchListings } = require("../catalog/source");
const { buildCatalog, requestedWindow } = require("../catalog/build");
const { addDays } = require("../orders/visitTime");

/** null (nothing to offer) means no on_search is sent */
const createSearch = (config, tag, fetchListingsImpl = fetchListings) => async ({ message }) => {
  // TAG says which days each listing can be booked on, for the days asked (the next 60 when no end was asked): closed days are not offered
  const window = requestedWindow(message?.intent);
  const [listings, openDays] = await Promise.all([fetchListingsImpl(config), tag.openDays(window.first, window.last || addDays(window.first, 59))]);
  const catalog = buildCatalog(listings.filter((listing) => openDays[listing.id]), message?.intent, config, new Date(), openDays);
  return catalog ? { message: { catalog } } : null;
};

module.exports = { createSearch };
