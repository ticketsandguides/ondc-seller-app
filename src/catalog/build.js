/**
 * TAG listings as an ONDC TRV14 catalogue: one provider, one location and one parent item per listing, one child item per ticket type.
 * TAG sells its own experiences and events, not monument or museum tickets, so they are listed under the ONDC categories for those two.
 */
const { istDay, istClock, atClock, addDays, slotWindow, durationMinutes, startOfDay, endOfDay } = require("../orders/visitTime");
const { fulfillmentId } = require("../orders/fulfillmentIds");
const { randomUUID } = require("crypto");

const CATEGORIES = {
  experiences: { id: "C1", name: "Experiences", code: "EXPERIENCE" },
  events: { id: "C2", name: "Events", code: "EVENTS_WORKSHOPS" },
};
const categoryOf = (listing) => CATEGORIES[listing.kind] || CATEGORIES.experiences;
/** the entry-pass use case has one top-level category: ours sit under it, each with its own code */
const TOP_CATEGORY = { id: "C0", name: "Culture & Heritage", code: "CULTURE_HERITAGE" };

/** what the website charges: the curator's price plus the platform fee when it is charged on top, rounded as at checkout */
function customerPrice(price, listing) {
  const value = Number(price), rate = listing.platformFeeMode === "ON_TOP" ? Number(listing.platformFeeRate) || 0 : 0;
  if (!Number.isFinite(value) || value <= 0) return null;
  return String(Math.round((value + Math.round(value * rate) / 100) * 100) / 100);
}

const onSale = (listing, day, lastDay = day) => !listing.pricePlan?.soldOut && !(listing.eventEndDate && istDay(listing.eventEndDate) < day) && !(listing.eventStartDate && istDay(listing.eventStartDate) > lastDay) && customerPrice(listing.price, listing) !== null;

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
 * The windows a listing is visited in on one day, from what the listing says. With start times, one for each, ending at the end time written
 * with it ("9:00 AM - 1:00 PM"), else at the start plus how long a visit lasts (the listing's minutes, else its older duration text), else, for an
 * event, when it closes that day, else at the end of the day. With no start times, an event is open for its hours and anything else for the whole day.
 */
function windowsOf(listing, day) {
  const length = listing.durationMinutes || durationMinutes(listing.duration);
  const hours = listing.dailyHours;
  const closing = hours ? (hours.close > hours.open ? atClock(day, hours.close) : atClock(addDays(day, 1), hours.close)) : null;
  const slots = (listing.timeSlots || []).map(slotWindow).filter(Boolean);
  if (!slots.length) {
    return hours ? [{ clock: null, start: atClock(day, hours.open), end: closing }] : [{ clock: null, start: startOfDay(day), end: endOfDay(day) }];
  }
  const byStart = new Map(slots.map((slot) => [slot.start, slot]));
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start)).map((slot) => {
    const start = atClock(day, slot.start);
    const stated = slot.end && slot.end > slot.start ? atClock(day, slot.end) : null;
    const counted = length ? new Date(Date.parse(start) + length * 60000).toISOString() : null;
    const limit = closing || endOfDay(day);
    const end = stated || (counted && counted < limit ? counted : limit);
    return { clock: slot.start, start, end };
  });
}

/**
 * When the visit can happen: one fulfillment for each day the buyer asked for (never before today, at most config.maxFulfillmentDays) and each
 * start time. An event runs only on its own days inside the days asked; an experience on every day of them. A start time that has already
 * passed today is not offered for today.
 */
function fulfillmentsFor(listing, window, now, maxDays, openDays) {
  const first = listing.eventStartDate ? istDay(listing.eventStartDate) : "";
  const last = listing.eventEndDate ? istDay(listing.eventEndDate) : "";
  const start = first > window.first ? first : window.first;
  const end = listing.kind === "events" && last ? (window.last && window.last < last ? window.last : last) : (window.last || addDays(start, 59));
  const today = istDay(now.toISOString()), clockNow = istClock(now.toISOString());
  const fulfillments = [];
  // the days TAG says the listing can be booked on (every day when TAG was not asked)
  const days = openDays ? (openDays[listing.id] || []).filter((day) => day >= start && day <= end) : null;
  for (let day = start, n = 0; days ? n < days.length && n < maxDays : day <= end && n < maxDays; n++) {
    if (days) day = days[n];
    for (const visit of windowsOf(listing, day)) {
      if (visit.clock && day === today && visit.clock <= clockNow) continue;
      fulfillments.push({
        id: fulfillmentId(listing.id, visit.clock, day),
        type: "VISIT",
        stops: [{ id: "1", type: "START", time: { range: { start: visit.start, end: visit.end } } }],
        vehicle: { category: "SITE" },
      });
    }
    if (!days) day = addDays(day, 1);
  }
  return fulfillments;
}

/**
 * The days a search asks for: a range (start to end) or one moment. Days that have passed are not offered; with no end asked, an event is
 * offered until its own last day and an experience for the first day only (last is null).
 */
function requestedWindow(intent, now = new Date()) {
  const stopTime = intent?.fulfillment?.stops?.[0]?.time;
  const today = istDay(now.toISOString());
  const askedFirst = istDay(stopTime?.range?.start || stopTime?.timestamp);
  const askedLast = istDay(stopTime?.range?.end) || askedFirst;
  const first = askedFirst > today ? askedFirst : today;
  return { first, last: askedLast ? (askedLast > first ? askedLast : first) : null };
}

const tag = (code, entries) => ({ descriptor: { code }, display: false, list: entries.filter(([, value]) => value).map(([key, value]) => ({ descriptor: { code: key }, value })) });

/** the listings that can be offered for this search, each with the fulfillments it is offered on */
function offeredFor(listings, intent, config, now, openDays) {
  const wanted = intent?.category?.descriptor?.code;
  const window = requestedWindow(intent, now);
  // a search for a category answers with the listings in that category; a search for none answers with all of them
  return listings
    .filter((listing) => onSale(listing, window.first, window.last || "9999-12-31") && (!wanted || wanted === categoryOf(listing).code))
    .map((listing) => ({ listing, fulfillments: fulfillmentsFor(listing, window, now, config.maxFulfillmentDays || 14, openDays) }))
    .filter((entry) => entry.fulfillments.length)
    .map((entry) => ({ ...entry.listing, fulfillmentsOffered: entry.fulfillments }));
}

const DESCRIPTOR = { name: "Tickets and Guides", short_desc: "Experiences and event tickets", long_desc: "Book experiences and event tickets with local curators" };

/** where a listing is: its name, where it is and a picture */
function locationOf(listing, config) {
  const name = listing.venueName || listing.location || listing.title;
  return {
    id: `L${listing.id}`,
    descriptor: {
      name,
      short_desc: String(listing.location || listing.venueName || listing.shortDescription || listing.title).slice(0, 200),
      ...(listing.image ? { images: [{ url: new URL(listing.image, config.publicSiteApiUrl).href, size_type: "md" }] } : {}),
    },
  };
}

/** the time the answer covers: the days the buyer app asked for (UTC, to the millisecond) */
function coveredRange(intent, now) {
  const window = requestedWindow(intent, now);
  return { start: startOfDay(window.first), end: endOfDay(window.last || window.first) };
}

/** the catalogue for some offered listings; `withItems` false leaves out what is sold (the first page of a paginated answer) */
function catalogOf(offered, allOffered, buyerTerms, config, range, { withItems = true, pagination = null } = {}) {
  return {
    descriptor: DESCRIPTOR,
    providers: [{
      id: "TAG",
      descriptor: DESCRIPTOR,
      categories: [
        { id: TOP_CATEGORY.id, descriptor: { name: TOP_CATEGORY.name, code: TOP_CATEGORY.code } },
        ...Object.values(CATEGORIES).filter((c) => allOffered.some((listing) => categoryOf(listing).id === c.id)).map((c) => ({ id: c.id, parent_category_id: TOP_CATEGORY.id, descriptor: { name: c.name, code: c.code } })),
      ],
      time: { range },
      locations: offered.map((listing) => locationOf(listing, config)),
      ...(withItems ? { items: offered.flatMap((listing) => itemsFor(listing, config)), fulfillments: offered.flatMap((listing) => listing.fulfillmentsOffered) } : {}),
      payments: [{ collected_by: "BAP" }],
    }],
    tags: [...termsTags(buyerTerms, config, { settlement: false }), ...(pagination ? [paginationTag(pagination)] : [])],
  };
}

const paginationTag = ({ id, current, max }) => ({
  descriptor: { code: "PAGINATION", name: "Pagination" },
  display: true,
  list: [["PAGINATION_ID", id], ...(current ? [["CURRENT_PAGE_NUMBER", String(current)]] : []), ["MAX_PAGE_NUMBER", String(max)]].map(([key, value]) => ({ descriptor: { code: key }, value })),
});

/** returns null when there is nothing to offer for this search */
function buildCatalog(listings, intent, config, now = new Date(), openDays = null) {
  const offered = offeredFor(listings, intent, config, now, openDays);
  if (!offered.length) return null;
  return catalogOf(offered, offered, (intent?.tags || []).find((t) => t.descriptor?.code === "BAP_TERMS"), config, coveredRange(intent, now));
}

/**
 * The answer as pages, when more listings are offered than a page holds: first the provider's details with no items, then each page of
 * listings with its items and fulfillments, every one carrying the same pagination id and the number of pages. One page (or none) is the plain catalogue.
 */
function buildCatalogPages(listings, intent, config, now = new Date(), openDays = null, paginationId = randomUUID()) {
  const offered = offeredFor(listings, intent, config, now, openDays);
  if (!offered.length) return null;
  const buyerTerms = (intent?.tags || []).find((t) => t.descriptor?.code === "BAP_TERMS");
  const size = Number(config.catalogPageSize) || 50, range = coveredRange(intent, now);
  if (offered.length <= size) return [catalogOf(offered, offered, buyerTerms, config, range)];
  const chunks = [];
  for (let i = 0; i < offered.length; i += size) chunks.push(offered.slice(i, i + size));
  return [
    catalogOf(offered, offered, buyerTerms, config, range, { withItems: false, pagination: { id: paginationId, max: chunks.length } }),
    ...chunks.map((chunk, index) => catalogOf(chunk, offered, buyerTerms, config, range, { pagination: { id: paginationId, current: index + 1, max: chunks.length } })),
  ];
}

/** the buyer app's terms as it sent them, and ours next to them: TAG accepts the buyer finder fee and the settlement terms the buyer app proposes */
function termsTags(buyerTerms, config, { settlement = true } = {}) {
  const buyerValue = (code) => buyerTerms?.list?.find((e) => e.descriptor?.code === code)?.value;
  return [
    ...(buyerTerms ? [buyerTerms] : []),
    tag("BPP_TERMS", [
      ["BUYER_FINDER_FEES_PERCENTAGE", buyerValue("BUYER_FINDER_FEES_PERCENTAGE")],
      ["BUYER_FINDER_FEES_TYPE", buyerValue("BUYER_FINDER_FEES_TYPE")],
      ["STATIC_TERMS", config.termsUrl],
      ...(settlement ? [["SETTLEMENT_BASIS", buyerValue("SETTLEMENT_BASIS")], ["SETTLEMENT_WINDOW", buyerValue("SETTLEMENT_WINDOW")]] : []),
    ]),
  ];
}

module.exports = { buildCatalog, buildCatalogPages, requestedWindow, customerPrice, onSale, categoryOf, termsTags };
