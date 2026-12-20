const { fetchListings } = require("../catalog/source");
const { checkConfirmation } = require("../orders/confirmation");
const { orderMessage } = require("../orders/orderMessage");
const { newOrderId, newEntryCode, authorizationFor } = require("../orders/entryTicket");
const { refused } = require("./select");

/** the payment was collected by the buyer app; its signed statement must match the quote to the paisa */
const createConfirm = (config, { quotes, orders }, fetchListingsImpl = fetchListings) => async ({ context, message }) => {
  let order = await orders.findByTransaction(context);
  if (!order) {
    const quote = await quotes.latestQuote(context);
    const { confirmation, error } = checkConfirmation(message?.order, quote);
    if (error) return refused(message?.order, error);
    const titles = new Map((await fetchListingsImpl(config)).map((l) => [l.id, l.title]));
    order = await orders.createOrder(context, {
      ...confirmation,
      orderId: newOrderId(),
      entryCode: newEntryCode(),
      quoteId: quote.quoteId,
      visitDate: quote.visitDate,
      buyerAppTerms: message.order.tags,
      lines: quote.lines.map((l) => ({ ...l, title: titles.get(l.listingId) || `Listing ${l.listingId}` })),
    });
  }
  return { message: orderMessage(order, { authorization: await authorizationFor(order) }) };
};

module.exports = { createConfirm };
