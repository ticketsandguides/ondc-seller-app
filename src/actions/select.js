const { readSelection, quoteFrom } = require("../orders/quote");
const { refuse } = require("../orders/errors");
const { submissionIdOf } = require("../forms/visitorForm");

/** what select and init share: ask TAG for the price and availability of the selection, and keep the quote */
const createQuoteFor = (quotes, tag, forms) => async (context, order) => {
  const { selection, error } = readSelection(order);
  if (error) return { error };
  // the visitor details the buyer app collected with our form: they must be ones we issued, and are tied to this transaction
  const submissionId = submissionIdOf(order.items);
  if (submissionId && !(await forms.attach(context, submissionId))) return refuse("form");
  const result = quoteFrom(selection, await tag.quote(selection));
  if (result.quote) await quotes.saveQuote(context, result.quote);
  return result;
};

const refused = (order, error) => ({ message: { order: { provider: { id: "TAG" }, items: order?.items || [] } }, error });

const createSelect = (quoteFor, { offerMessage }) => async ({ context, message }) => {
  const { quote, error } = await quoteFor(context, message?.order);
  return error ? refused(message?.order, error) : { message: offerMessage(quote) };
};

module.exports = { createQuoteFor, createSelect, refused };
