const { fetchListings } = require("../catalog/source");
const { buildCatalogPages, requestedWindow } = require("../catalog/build");
const { addDays } = require("../orders/visitTime");

/** null (nothing to offer) means no on_search is sent; a list is the pages of a long catalogue, sent one after the other */
const createSearch = (config, tag, fetchListingsImpl = fetchListings) => async ({ context, message }) => {
  // TAG says which days each listing can be booked on, for the days asked (the next 60 when no end was asked): closed days are not offered
  const window = requestedWindow(message?.intent);
  const [listings, openDays] = await Promise.all([fetchListingsImpl(config), tag.openDays(window.first, window.last || addDays(window.first, 59))]);
  // a certification buyer app (ONDC's Workbench) searches for a category TAG does not list: it is answered with everything TAG offers
  const { category, ...anyCategory } = message?.intent || {};
  const intent = config.certificationBuyerApps?.includes(context?.bap_id) ? anyCategory : message?.intent;
  const pages = buildCatalogPages(listings.filter((listing) => openDays[listing.id]), intent, config, new Date(), openDays, context?.transaction_id);
  if (!pages) return null;
  return pages.length === 1 ? { message: { catalog: pages[0] } } : pages.map((catalog) => ({ message: { catalog } }));
};

module.exports = { createSearch };
