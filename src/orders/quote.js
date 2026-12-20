/** Prices what a buyer selected. Pure: listings and the request in, a priced quote or an ONDC error out. */
const { customerPrice, onSale } = require("../catalog/build");

const MAX_PER_TICKET_TYPE = 10;
const VALID_MINUTES = 15;

const ERRORS = {
  unavailable: { code: "93202", message: "Selected experience is not available" },
  quantity: { code: "93203", message: `Choose between 1 and ${MAX_PER_TICKET_TYPE} tickets of each type, without repeating one` },
  date: { code: "93204", message: "The experience cannot be booked for that date" },
};
const refuse = (kind) => ({ error: { type: "DOMAIN-ERROR", ...ERRORS[kind] } });

const paise = (rupees) => Math.round(Number(rupees) * 100);
const rupees = (value) => (value / 100).toFixed(2);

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
      unitPrice: rupees(paise(unit)), lineAmount: rupees(paise(unit) * quantity),
    });
  }
  return {
    quote: {
      visitDate, lines,
      totalAmount: rupees(lines.reduce((sum, line) => sum + paise(line.lineAmount), 0)),
      validUntil: new Date(now.getTime() + VALID_MINUTES * 60000),
      validFor: `PT${VALID_MINUTES}M`,
    },
  };
}

module.exports = { priceSelection, MAX_PER_TICKET_TYPE };
