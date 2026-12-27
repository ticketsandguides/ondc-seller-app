/** What a buyer selected, and the quote made from TAG's price for it. Both pure. */
const { refuse } = require("./errors");
const { toPaise, toRupees } = require("./money");
const { istDay } = require("./visitTime");
const { readFulfillmentId } = require("./fulfillmentIds");

const MAX_PER_TICKET_TYPE = 10;
const VALID_MINUTES = 15;
const TICKET_TYPES = { adult: "adults", child: "children" };

/** the tickets of one listing, as TAG's seller API takes them */
function readSelection(order) {
  if (order?.provider?.id !== "TAG" || !Array.isArray(order.items) || !order.items.length) return refuse("unavailable");
  // the fulfillment the buyer picked names the day and the start time; a day sent only as a timestamp is read too
  const picked = readFulfillmentId(order.fulfillments?.[0]?.id) || readFulfillmentId(order.items[0]?.fulfillment_ids?.[0]) || {};
  const selection = { listingId: null, visitDate: picked.day || istDay(order.fulfillments?.[0]?.stops?.[0]?.time?.timestamp || order.fulfillments?.[0]?.stops?.[0]?.time?.range?.start) || null, timeSlot: picked.clock || null, adults: 0, children: 0 };
  const seen = new Set();
  for (const item of order.items) {
    const match = /^L(\d+)-(adult|child)$/.exec(String(item.id));
    if (!match) return refuse("unavailable");
    const listingId = Number(match[1]);
    if (selection.listingId !== null && selection.listingId !== listingId) return refuse("oneListing");
    const quantity = item.quantity?.selected?.count;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_TICKET_TYPE || seen.has(item.id)) return refuse("quantity");
    seen.add(item.id);
    selection.listingId = listingId;
    selection[TICKET_TYPES[match[2]]] = quantity;
  }
  return { selection };
}

/** offer is TAG's answer to /quote */
function quoteFrom(selection, offer, now = new Date()) {
  if (!offer.ok) return refuse(offer.reason === "date" || offer.reason === "time" ? "date" : offer.reason === "quantity" ? "quantity" : "unavailable");
  const lines = [["adult", selection.adults], ["child", selection.children]]
    .filter(([, quantity]) => quantity > 0)
    .map(([type, quantity]) => ({
      catalogItemId: `L${selection.listingId}-${type}`, listingId: selection.listingId, ticketType: type.toUpperCase(), title: offer.title, quantity,
      unitPrice: toRupees(toPaise(offer.unitPrice[type])), lineAmount: toRupees(toPaise(offer.unitPrice[type]) * quantity),
    }));
  return {
    quote: {
      visitDate: offer.visitDate, visitTime: offer.visitTime || null, lines,
      ...(offer.place ? { place: offer.place, view: { place: offer.place, kind: offer.kind || null } } : {}), ...(offer.kind ? { kind: offer.kind } : {}),
      totalAmount: toRupees(toPaise(offer.total)),
      validUntil: new Date(now.getTime() + VALID_MINUTES * 60000),
      validFor: `PT${VALID_MINUTES}M`,
    },
  };
}

module.exports = { readSelection, quoteFrom, MAX_PER_TICKET_TYPE };
