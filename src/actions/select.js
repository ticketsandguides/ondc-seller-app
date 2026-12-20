const { readSelection, quoteFrom } = require("../orders/quote");
const { offerMessage } = require("../orders/orderMessage");

/** what select and init share: ask TAG for the price and availability of the selection, and keep the quote */
const createQuoteFor = (quotes, tag) => async (context, order) => {
  const { selection, error } = readSelection(order);
  if (error) return { error };
  const result = quoteFrom(selection, await tag.quote(selection));
  if (result.quote) await quotes.saveQuote(context, result.quote);
  return result;
};

const refused = (order, error) => ({ message: { order: { provider: { id: "TAG" }, items: order?.items || [] } }, error });

const createSelect = (quoteFor) => async ({ context, message }) => {
  const { quote, error } = await quoteFor(context, message?.order);
  return error ? refused(message?.order, error) : { message: offerMessage(quote) };
};

module.exports = { createQuoteFor, createSelect, refused };
