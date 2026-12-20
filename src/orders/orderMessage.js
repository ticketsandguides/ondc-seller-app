/** The ONDC "order" object, built the same way for every reply from select to cancel. */
const { cancellationTerms } = require("./cancellationPolicy");
const { toPaise, toRupees } = require("./money");

const money = (value) => ({ currency: "INR", value });
const ticketName = (line) => `${line.title} (${line.ticketType === "ADULT" ? "Adult" : "Child"})`;

const itemsOf = (lines) => lines.map((line) => ({
  id: line.catalogItemId,
  parent_item_id: `L${line.listingId}`,
  descriptor: { name: ticketName(line), code: "ENTRY_PASS" },
  price: money(line.unitPrice),
  quantity: { selected: { count: line.quantity - (line.cancelledQuantity || 0) } },
  fulfillment_ids: ["F1"],
}));

/** GST is inside the price, as on the website. Cancelled tickets show as a refund of their value, plus the charge kept. */
function quoteOf(lines, cancellations = [], ttl) {
  const entry = (title, line, quantity, sign) => ({
    title,
    item: { id: line.catalogItemId, price: money(line.unitPrice), quantity: { selected: { count: quantity } } },
    price: money(toRupees(sign * toPaise(line.unitPrice) * quantity)),
  });
  const breakup = [
    ...lines.map((line) => entry("BASE_PRICE", line, line.quantity, 1)),
    { title: "TAX", price: money("0.00") },
    ...lines.filter((line) => line.cancelledQuantity > 0).map((line) => entry("REFUND", line, line.cancelledQuantity, -1)),
  ];
  if (cancellations.length) breakup.push({ title: "CANCELLATION_CHARGES", price: money(toRupees(cancellations.reduce((sum, c) => sum + toPaise(c.feeAmount), 0))) });
  return { price: money(toRupees(breakup.reduce((sum, b) => sum + toPaise(b.price.value), 0))), breakup, ...(ttl ? { ttl } : {}) };
}

function fulfillmentOf({ visitDate, state, authorization }) {
  const stop = { type: "START", ...(visitDate ? { time: { timestamp: `${visitDate}T00:00:00+05:30` } } : {}), ...(authorization ? { authorization } : {}) };
  return { id: "F1", type: "VISIT", ...(state ? { state: { descriptor: { code: state } } } : {}), stops: [stop], vehicle: { category: "SITE" } };
}

/** select and init: an offer, not yet an order */
function offerMessage(quote, extra = {}) {
  return {
    order: {
      provider: { id: "TAG" },
      items: itemsOf(quote.lines),
      fulfillments: [fulfillmentOf({ visitDate: quote.visitDate })],
      quote: quoteOf(quote.lines, [], quote.validFor),
      ...extra,
    },
  };
}

function orderMessage(order, { status, authorization, cancellations = order.cancellations, lines = order.lines } = {}) {
  const orderStatus = status || order.status;
  return {
    order: {
      id: order.orderId,
      status: orderStatus,
      provider: { id: "TAG" },
      items: itemsOf(lines),
      fulfillments: [fulfillmentOf({ visitDate: order.visitDate, state: orderStatus === "CANCELLED" ? "CANCELLED" : "CONFIRMED", authorization })],
      quote: quoteOf(lines, cancellations),
      billing: order.billing,
      payments: [{ id: "PA1", collected_by: "BAP", status: "PAID", type: "PRE_ORDER", params: { transaction_id: order.paymentReference, currency: "INR", amount: order.paidAmount } }],
      cancellation_terms: cancellationTerms(),
      ...(order.buyerAppTerms ? { tags: order.buyerAppTerms } : {}),
      created_at: order.createdAt,
      updated_at: order.updatedAt,
    },
  };
}

module.exports = { offerMessage, orderMessage, itemsOf, quoteOf };
