/** Prices what a buyer selected. Pure: listings and the request in, a priced quote or an ONDC error out. */
const { customerPrice, onSale } = require("../catalog/build");
const { refuse } = require("./errors");
const { toPaise, toRupees } = require("./money");

const MAX_PER_TICKET_TYPE = 10;
const VALID_MINUTES = 15;

function priceSelection(listings, order, now = new Date()) {
  if (order?.provider?.id !== "TAG" || !Array.isArray(order.items) || !order.items.length) return refuse("unavailable");
  const today = now.toISOString().slice(0, 10);
  const asked = String(order.fulfillments?.[0]?.stops?.[0]?.time?.timestamp || "").slice(0, 10);
  if (asked && asked < today) return refuse("date");
  const visitDate = asked || null;

  const lines = [], seen = new Set();
  for (const item of order.items) {
    const match = /^L(\d+)-(adult|child)$/.exec(String(item.id));
    const listing = match && listings.find((l) => l.id === Number(match[1]));
    if (!listing || !onSale(listing, today)) return refuse("unavailable");
    if (visitDate && ((listing.eventStartDate && visitDate < listing.eventStartDate) || (listing.eventEndDate && visitDate > listing.eventEndDate))) return refuse("date");
    const unit = customerPrice(match[2] === "adult" ? listing.price : listing.childPrice, listing);
    if (unit === null) return refuse("unavailable");
    const quantity = item.quantity?.selected?.count;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_TICKET_TYPE || seen.has(item.id)) return refuse("quantity");
    seen.add(item.id);
    lines.push({
      catalogItemId: item.id, listingId: listing.id, ticketType: match[2].toUpperCase(), title: listing.title, quantity,
      unitPrice: toRupees(toPaise(unit)), lineAmount: toRupees(toPaise(unit) * quantity),
    });
  }
  return {
    quote: {
      visitDate, lines,
      totalAmount: toRupees(lines.reduce((sum, line) => sum + toPaise(line.lineAmount), 0)),
      validUntil: new Date(now.getTime() + VALID_MINUTES * 60000),
      validFor: `PT${VALID_MINUTES}M`,
    },
  };
}

module.exports = { priceSelection, MAX_PER_TICKET_TYPE };
