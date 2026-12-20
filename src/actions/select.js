const { fetchListings } = require("../catalog/source");
const { priceSelection } = require("../orders/quote");

const money = (value) => ({ currency: "INR", value });

/** the on_select body: what was selected, priced line by line. GST is inside the price, as on the website. */
function orderMessage(order, quote) {
  return {
    order: {
      provider: { id: "TAG" },
      items: quote.lines.map((line) => ({
        id: line.catalogItemId,
        parent_item_id: `L${line.listingId}`,
        descriptor: { name: `${line.title} (${line.ticketType === "ADULT" ? "Adult" : "Child"})`, code: "ENTRY_PASS" },
        price: money(line.unitPrice),
        quantity: { selected: { count: line.quantity } },
        fulfillment_ids: ["F1"],
      })),
      fulfillments: [{ id: "F1", type: "VISIT", vehicle: { category: "SITE" }, ...(order.fulfillments?.[0]?.stops ? { stops: order.fulfillments[0].stops } : {}) }],
      quote: {
        price: money(quote.totalAmount),
        breakup: [
          ...quote.lines.map((line) => ({
            title: "BASE_PRICE",
            item: { id: line.catalogItemId, price: money(line.unitPrice), quantity: { selected: { count: line.quantity } } },
            price: money(line.lineAmount),
          })),
          { title: "TAX", price: money("0.00") },
        ],
        ttl: quote.validFor,
      },
    },
  };
}

const createSelect = (config, quotes, fetchListingsImpl = fetchListings) => async ({ context, message }) => {
  const result = priceSelection(await fetchListingsImpl(config), message?.order);
  if (result.error) return { message: { order: { provider: { id: "TAG" }, items: message?.order?.items || [] } }, error: result.error };
  await quotes.saveQuote(context, result.quote);
  return { message: orderMessage(message.order, result.quote) };
};

module.exports = { createSelect };
