const { fetchListings } = require("../catalog/source");
const { priceSelection } = require("../orders/quote");
const { offerMessage } = require("../orders/orderMessage");

/** what select and init share: price the selection from today's listings and keep the quote */
const createQuoteFor = (config, quotes, fetchListingsImpl = fetchListings) => async (context, order) => {
  const result = priceSelection(await fetchListingsImpl(config), order);
  if (result.quote) await quotes.saveQuote(context, result.quote);
  return result;
};

const refused = (order, error) => ({ message: { order: { provider: { id: "TAG" }, items: order?.items || [] } }, error });

const createSelect = (quoteFor) => async ({ context, message }) => {
  const { quote, error } = await quoteFor(context, message?.order);
  return error ? refused(message?.order, error) : { message: offerMessage(quote) };
};

module.exports = { createQuoteFor, createSelect, refused };
