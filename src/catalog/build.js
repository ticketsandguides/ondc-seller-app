/**
 * TAG listings as an ONDC TRV14 catalogue: one provider, one location and one parent item per listing, one child item per ticket type.
 * TAG sells its own experiences and events, not monument or museum tickets, so they are listed under the ONDC categories for those two.
 */
const CATEGORIES = {
  experiences: { id: "C1", name: "Experiences", code: "EXPERIENCE" },
  events: { id: "C2", name: "Events & Workshops", code: "EVENTS_WORKSHOPS" },
};
const categoryOf = (listing) => CATEGORIES[listing.kind] || CATEGORIES.experiences;

/** what the website charges: the curator's price plus the platform fee when it is charged on top, rounded as at checkout */
function customerPrice(price, listing) {
  const value = Number(price), rate = listing.platformFeeMode === "ON_TOP" ? Number(listing.platformFeeRate) || 0 : 0;
  if (!Number.isFinite(value) || value <= 0) return null;
  return String(Math.round((value + Math.round(value * rate) / 100) * 100) / 100);
}

const onSale = (listing, day) => !listing.pricePlan?.soldOut && !(listing.eventEndDate && listing.eventEndDate < day) && customerPrice(listing.price, listing) !== null;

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
  const shared = { location_ids: [parent], category_ids: [categoryOf(listing).id], fulfillment_ids: ["F1"] };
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

const tag = (code, entries) => ({ descriptor: { code }, display: false, list: entries.filter(([, value]) => value).map(([key, value]) => ({ descriptor: { code: key }, value })) });

/** returns null when there is nothing to offer for this search */
function buildCatalog(listings, intent, config, today = new Date().toISOString().slice(0, 10)) {
  const wanted = intent?.category?.descriptor?.code;
  const asked = String(intent?.fulfillment?.stops?.[0]?.time?.timestamp || "").slice(0, 10);
  const day = asked > today ? asked : today;
  // a search for a category answers with the listings in that category; a search for none answers with all of them
  const offered = listings.filter((listing) => onSale(listing, day) && (!wanted || wanted === categoryOf(listing).code));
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
      fulfillments: [{ id: "F1", type: "VISIT", vehicle: { category: "SITE" } }],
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
