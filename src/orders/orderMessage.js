/** The ONDC "order" object, built the same way for every reply from select to cancel. */
const { cancellationTerms } = require("./cancellationPolicy");
const { toPaise, toRupees } = require("./money");
const { startOfDay, endOfDay, atClock } = require("./visitTime");
const { fulfillmentId } = require("./fulfillmentIds");
const { xinputFor } = require("../forms/visitorForm");
const { categoryOf } = require("../catalog/build");

const money = (value) => ({ currency: "INR", value });
const ticketName = (line) => `${line.title} (${line.ticketType === "ADULT" ? "Adult" : "Child"})`;

/** the visit to that event or experience, at the start time that was chosen when it has any */
const fulfillmentIdOf = (lines, visitTime, visitDate) => fulfillmentId(lines[0].listingId, visitTime, visitDate);

/** who the ticket is for, as TAG's website treats it: a child is under 18 and an adult is 18 or over */
const farePolicyOf = (line) => ({
  descriptor: { code: "FARE_POLICY" },
  list: line.ticketType === "ADULT"
    ? [{ descriptor: { code: "MIN_AGE" }, value: "18" }]
    : [{ descriptor: { code: "MIN_AGE" }, value: "1" }, { descriptor: { code: "MAX_AGE" }, value: "17" }],
});

/** an entry pass is not replaced: the terms page says what is offered instead */
const replacementTerms = (site) => (site?.termsUrl ? { replacement_terms: [{ external_ref: { mimetype: "text/html", url: site.termsUrl } }] } : {});

/** the experience itself: the abstract parent its ticket items hang from, as the catalogue lists it */
const parentItemOf = (lines, visitTime, visitDate, view) => ({
  id: `L${lines[0].listingId}`,
  descriptor: { name: lines[0].title, code: "ABSTRACT", ...(view.image ? { images: [{ url: view.image, size_type: "md" }] } : {}) },
  location_ids: [`L${lines[0].listingId}`],
  ...(view.categoryId ? { category_ids: [view.categoryId] } : {}),
  fulfillment_ids: [fulfillmentIdOf(lines, visitTime, visitDate)],
});

const itemsOf = (lines, visitTime, visitDate, xinput, view = {}) => [parentItemOf(lines, visitTime, visitDate, view), ...lines.map((line) => ({
  id: line.catalogItemId,
  parent_item_id: `L${line.listingId}`,
  descriptor: { name: ticketName(line), code: "ENTRY_PASS", ...(view.image ? { images: [{ url: view.image, size_type: "md" }] } : {}) },
  price: money(line.unitPrice),
  quantity: { selected: { count: line.quantity - (line.cancelledQuantity || 0) }, ...(view.categoryId ? { minimum: { count: line.ticketType === "ADULT" ? 1 : 0 }, maximum: { count: 10 } } : {}) },
  ...(view.categoryId ? { category_ids: [view.categoryId] } : {}),
  tags: [farePolicyOf(line)],
  location_ids: [`L${line.listingId}`],
  fulfillment_ids: [fulfillmentIdOf(lines, visitTime, visitDate)],
  ...(xinput ? { xinput } : {}),
}))];

/** TAX is what was charged above the ticket prices (GST), for the tickets still held. Cancelled tickets show as a refund of their value, plus the charge kept. */
function quoteOf(lines, cancellations = [], ttl, total) {
  const entry = (title, line, quantity, sign) => ({
    title,
    item: { id: line.catalogItemId, price: money(line.unitPrice), quantity: { selected: { count: quantity } } },
    price: money(toRupees(sign * toPaise(line.unitPrice) * quantity)),
  });
  const value = (quantityOf) => lines.reduce((sum, line) => sum + toPaise(line.unitPrice) * quantityOf(line), 0);
  const sold = value((line) => line.quantity);
  const held = value((line) => line.quantity - (line.cancelledQuantity || 0));
  const tax = total === undefined || !sold ? 0 : Math.round(((toPaise(total) - sold) * held) / sold);
  const breakup = [
    ...lines.map((line) => entry("BASE_PRICE", line, line.quantity, 1)),
    { title: "TAX", price: money(toRupees(tax)) },
    ...lines.filter((line) => line.cancelledQuantity > 0).map((line) => entry("REFUND", line, line.cancelledQuantity, -1)),
  ];
  if (cancellations.length) breakup.push({ title: "CANCELLATION_CHARGES", price: money(toRupees(cancellations.reduce((sum, c) => sum + toPaise(c.feeAmount), 0))) });
  return { price: money(toRupees(breakup.reduce((sum, b) => sum + toPaise(b.price.value), 0))), breakup, ...(ttl ? { ttl } : {}) };
}

/** how to reach TAG about the visit: shown on the stop (instructions) and as the fulfillment's agent */
function fulfillmentOf({ id, visitDate, visitTime, state, authorization, site = {} }) {
  const stop = {
    id: "1",
    type: "START",
    ...(site.url ? { instructions: { additional_desc: { url: site.url, content_type: "text/html" } } } : {}),
    // a start time that was chosen is the moment the visit starts; with none, the visit can be made at any time that day, which is the whole day
    ...(visitDate ? { time: visitTime ? { timestamp: atClock(visitDate, visitTime) } : { range: { start: startOfDay(visitDate), end: endOfDay(visitDate) } } } : {}),
    ...(authorization ? { authorization } : {}),
  };
  const contact = { ...(site.phone ? { phone: site.phone } : {}), ...(site.email ? { email: site.email } : {}) };
  return {
    id,
    type: "VISIT",
    ...(state ? { state: { descriptor: { code: state } } } : {}),
    stops: [stop],
    ...(Object.keys(contact).length ? { agent: { organization: { contact } } } : {}),
    vehicle: { category: "SITE" },
  };
}

/** where the visit is (name, address, picture), as buyer apps show it with the offer */
const providerOf = (place, listingId, imageUrl, gps) => {
  if (!place?.name) return { id: "TAG" };
  const image = imageUrl(place.image);
  return {
    id: "TAG",
    descriptor: { name: "Tickets and Guides", ...(image ? { images: [{ url: image, size_type: "md" }] } : {}) },
    locations: [{ id: `L${listingId}`, ...(gps ? { gps } : {}), descriptor: { name: String(place.name).slice(0, 200), ...(place.address ? { short_desc: String(place.address).slice(0, 200) } : {}), ...(image ? { images: [{ url: image, size_type: "md" }] } : {}) } }],
  };
};

/** select and init: an offer, not yet an order */
function offerMessage(quote, extra = {}, site, xinput, imageUrl = () => null, gps = null) {
  const view = { categoryId: categoryOf({ kind: quote.kind }).id, image: imageUrl(quote.place?.image) };
  return {
    order: {
      provider: providerOf(quote.place, quote.lines[0].listingId, imageUrl, gps),
      items: itemsOf(quote.lines, quote.visitTime, quote.visitDate, xinput, view),
      fulfillments: [fulfillmentOf({ id: fulfillmentIdOf(quote.lines, quote.visitTime, quote.visitDate), visitDate: quote.visitDate, visitTime: quote.visitTime, site })],
      quote: quoteOf(quote.lines, [], quote.validFor, quote.totalAmount),
      cancellation_terms: cancellationTerms(),
      ...replacementTerms(site),
      ...extra,
    },
  };
}

/** who cancelled and why: only the buyer cancels an entry pass, with the reason id the buyer app gave */
const cancellationOf = (reasonId, cancelledBy = "CONSUMER") => (reasonId ? { cancelled_by: cancelledBy, reason: { descriptor: { code: String(reasonId) } } } : null);

function orderMessage(order, { status, authorization, reasonId, cancelledBy, cancellations = order.cancellations, lines = order.lines, site, imageUrl = () => null, gps = null } = {}) {
  const orderStatus = status || order.status;
  const last = cancellations.findLast((c) => c.reasonId);
  const cancellation = reasonId ? cancellationOf(reasonId, cancelledBy) : cancellationOf(last?.reasonId, last?.cancelledBy);
  const place = order.view?.place;
  const view = place ? { categoryId: categoryOf({ kind: order.view.kind }).id, image: imageUrl(place.image) } : {};
  return {
    order: {
      id: order.orderId,
      status: orderStatus,
      ...(cancellation ? { cancellation } : {}),
      provider: providerOf(place, lines[0].listingId, imageUrl, gps),
      items: itemsOf(lines, order.visitTime, order.visitDate, undefined, view),
      fulfillments: [fulfillmentOf({ id: fulfillmentIdOf(lines, order.visitTime, order.visitDate), visitDate: order.visitDate, visitTime: order.visitTime, state: orderStatus === "COMPLETED" ? "COMPLETED" : "CONFIRMED", authorization, site })],
      quote: quoteOf(lines, cancellations, undefined, order.paidAmount),
      billing: order.billing,
      payments: [{ id: "PA1", collected_by: "BAP", status: "PAID", type: "PRE_ORDER", params: { transaction_id: order.paymentReference, currency: "INR", amount: order.paidAmount } }],
      cancellation_terms: cancellationTerms(),
      ...replacementTerms(site),
      ...(order.buyerAppTerms ? { tags: order.buyerAppTerms } : {}),
      created_at: order.createdAt,
      updated_at: order.updatedAt,
    },
  };
}

/** the two builders with TAG's contact filled in from the configuration */
function createMessages(config) {
  const site = { url: config.supportUrl, email: config.supportEmail, phone: config.supportPhone, termsUrl: config.termsUrl };
  const imageUrl = (path) => (path && config.publicSiteApiUrl ? new URL(path, config.publicSiteApiUrl).href : path || null);
  return {
    offerMessage: (quote, extra) => offerMessage(quote, extra, site, xinputFor(config.subscriberUrl), imageUrl, config.defaultGps),
    orderForm: xinputFor(config.subscriberUrl),
    orderMessage: (order, options = {}) => orderMessage(order, { ...options, site, imageUrl, gps: config.defaultGps }),
  };
}

module.exports = { offerMessage, orderMessage, createMessages, itemsOf, quoteOf, fulfillmentIdOf };
