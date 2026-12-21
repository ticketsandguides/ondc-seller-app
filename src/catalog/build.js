/**
 * TAG listings as an ONDC TRV14 catalogue: one provider, one location and one parent item per listing, one child item per ticket type.
 * TAG sells its own experiences and events, not monument or museum tickets, so they are listed under the ONDC categories for those two.
 */
const { istDay, istClock, clockOf, atClock, startOfDay, endOfDay } = require("../orders/visitTime");
const { fulfillmentId } = require("../orders/fulfillmentIds");

const CATEGORIES = {
  experiences: { id: "C1", name: "Experiences", code: "EXPERIENCE" },
  events: { id: "C2", name: "Events", code: "EVENTS_WORKSHOPS" },
};
const categoryOf = (listing) => CATEGORIES[listing.kind] || CATEGORIES.experiences;

/** what the website charges: the curator's price plus the platform fee when it is charged on top, rounded as at checkout */
function customerPrice(price, listing) {
  const value = Number(price), rate = listing.platformFeeMode === "ON_TOP" ? Number(listing.platformFeeRate) || 0 : 0;
  if (!Number.isFinite(value) || value <= 0) return null;
  return String(Math.round((value + Math.round(value * rate) / 100) * 100) / 100);
}

const onSale = (listing, day, lastDay = day) => !listing.pricePlan?.soldOut && !(listing.eventEndDate && istDay(listing.eventEndDate) < day) && !(listing.eventStartDate && istDay(listing.eventStartDate) > lastDay) && customerPrice(listing.price, listing) !== null;

/** the start times of a listing that can be read, earliest first, as "HH:MM" */
const clocksOf = (listing) => [...new Set((listing.timeSlots || []).map(clockOf).filter(Boolean))].sort();

function itemsFor(listing, config) {
  const parent = `L${listing.id}`;
  const absolute = (path) => (path ? new URL(path, config.publicSiteApiUrl).href : null);
  const image = absolute(listing.image);
  const descriptor = (name, code) => ({
    name,
    code,
    short_desc: String(listing.shortDescription || listing.title).slice(0, 200),
    long_desc: String(listing.description || listing.shortDescription || listing.title),
    ...(image ? { images: [{ url: image, size_type: "md" }] } : {}),
  });
  const shared = { location_ids: [parent], category_ids: [categoryOf(listing).id], fulfillment_ids: listing.fulfillmentsOffered.map((f) => f.id) };
  const items = [{ id: parent, descriptor: descriptor(listing.title, "ABSTRACT"), ...shared }];
  for (const [type, label, raw] of [["adult", "Adult", listing.price], ["child", "Child", listing.childPrice]]) {
    const value = customerPrice(raw, listing);
    if (value === null) continue;
    items.push({
      id: `${parent}-${type}`,
      parent_item_id: parent,
      descriptor: descriptor(`${listing.title} (${label})`, "ENTRY_PASS"),
      price: { currency: "INR", value },
      quantity: { minimum: { count: type === "adult" ? 1 : 0 }, maximum: { count: 10 } },
      ...shared,
    });
  }
  return items;
}

/**
 * When the visit can happen, within the days the buyer asked for (first to last, never before today). An event runs only on its own days
 * inside that window; an experience on every day of it. A listing with start times has one fulfillment for each, beginning at that time;
 * a start time that has already passed today is not offered for today.
 */
function fulfillmentsFor(listing, window, now) {
  const first = listing.eventStartDate ? istDay(listing.eventStartDate) : "";
  const last = listing.eventEndDate ? istDay(listing.eventEndDate) : "";
  const start = first > window.first ? first : window.first;
  const end = listing.kind === "events" && last ? (window.last && window.last < last ? window.last : last) : (window.last || start);
  const today = istDay(now), clockNow = istClock(now);
  const fulfillments = [];
  for (const clock of clocksOf(listing).length ? clocksOf(listing) : [null]) {
    const nextDay = (day) => { const d = new Date(`${day}T12:00:00+05:30`); d.setUTCDate(d.getUTCDate() + 1); return istDay(d.toISOString()); };
    const begins = clock && start === today && clock <= clockNow ? nextDay(start) : start;
    if (begins > end) continue;
    fulfillments.push({
      id: fulfillmentId(listing.id, clock),
      type: "VISIT",
      stops: [{ id: "1", type: "START", time: { range: { start: clock ? atClock(begins, clock) : startOfDay(begins), end: endOfDay(end) } } }],
      vehicle: { category: "SITE" },
    });
  }
  return fulfillments;
}

const tag = (code, entries) => ({ descriptor: { code }, display: false, list: entries.filter(([, value]) => value).map(([key, value]) => ({ descriptor: { code: key }, value })) });

/** returns null when there is nothing to offer for this search */
function buildCatalog(listings, intent, config, now = new Date()) {
  const wanted = intent?.category?.descriptor?.code;
  // the days asked for: a range (start to end) or one moment; days that have passed are not offered
  const stopTime = intent?.fulfillment?.stops?.[0]?.time;
  const today = istDay(now.toISOString());
  const askedFirst = istDay(stopTime?.range?.start || stopTime?.timestamp);
  const askedLast = istDay(stopTime?.range?.end) || askedFirst;
  const first = askedFirst > today ? askedFirst : today;
  // with no end asked, an event is offered until its own last day and an experience for the first day only
  const window = { first, last: askedLast ? (askedLast > first ? askedLast : first) : null };
  // a search for a category answers with the listings in that category; a search for none answers with all of them
  const offered = listings
    .filter((listing) => onSale(listing, window.first, window.last || "9999-12-31") && (!wanted || wanted === categoryOf(listing).code))
    .map((listing) => ({ listing, fulfillments: fulfillmentsFor(listing, window, now) }))
    .filter((entry) => entry.fulfillments.length)
    .map((entry) => ({ ...entry.listing, fulfillmentsOffered: entry.fulfillments }));
  if (!offered.length) return null;

  const buyerTerms = (intent?.tags || []).find((t) => t.descriptor?.code === "BAP_TERMS");
  const buyerValue = (code) => buyerTerms?.list?.find((e) => e.descriptor?.code === code)?.value;
  const descriptor = { name: "Tickets and Guides", short_desc: "Experiences and event tickets", long_desc: "Book experiences and event tickets with local curators" };
  return {
    descriptor,
    providers: [{
      id: "TAG",
      descriptor,
      categories: Object.values(CATEGORIES).filter((c) => offered.some((listing) => categoryOf(listing).id === c.id)).map((c) => ({ id: c.id, descriptor: { name: c.name, code: c.code } })),
      locations: offered.map((listing) => ({ id: `L${listing.id}`, descriptor: { name: listing.venueName || listing.location || listing.title } })),
      items: offered.flatMap((listing) => itemsFor(listing, config)),
      fulfillments: offered.flatMap((listing) => listing.fulfillmentsOffered),
      payments: [{ collected_by: "BAP" }],
    }],
    tags: [
      ...(buyerTerms ? [buyerTerms] : []),
      tag("BPP_TERMS", [
        ["BUYER_FINDER_FEES_PERCENTAGE", buyerValue("BUYER_FINDER_FEES_PERCENTAGE")],
        ["BUYER_FINDER_FEES_TYPE", buyerValue("BUYER_FINDER_FEES_TYPE")],
        ["STATIC_TERMS", config.termsUrl],
        ["SETTLEMENT_BASIS", buyerValue("SETTLEMENT_BASIS")],
        ["SETTLEMENT_WINDOW", buyerValue("SETTLEMENT_WINDOW")],
      ]),
    ],
  };
}

module.exports = { buildCatalog, customerPrice, onSale };
