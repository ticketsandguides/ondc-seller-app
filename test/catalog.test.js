const test = require("node:test");
const assert = require("node:assert");
const { buildCatalog, customerPrice } = require("../src/catalog/build");

const config = { publicSiteApiUrl: "https://api.example.com", termsUrl: "https://example.com/terms" };
const listing = { id: 7, title: "Festival", price: 2500, childPrice: 350, platformFeeMode: "ON_TOP", platformFeeRate: 10, location: "Kamrup", image: "/api/partner/files/a" };
const intent = { category: { descriptor: { code: "EXPERIENCE" } } };

test("the price is what the website charges", () => {
  assert.strictEqual(customerPrice(2500, listing), "2750");
  assert.strictEqual(customerPrice(1000, { platformFeeMode: "FROM_TOTAL", platformFeeRate: 10 }), "1000");
  assert.strictEqual(customerPrice(null, listing), null);
});

test("a listing becomes a location, a parent item and one item per ticket type", () => {
  const provider = buildCatalog([listing], intent, config, new Date("2026-12-20T04:30:00Z")).providers[0];
  assert.deepStrictEqual(provider.items.map((i) => i.id), ["L7", "L7-adult", "L7-child"]);
  assert.strictEqual(provider.items[1].price.value, "2750");
  assert.strictEqual(provider.items[1].descriptor.images[0].url, "https://api.example.com/api/partner/files/a");
});

test("sold-out, past and unpriced listings, and other categories, are not offered", () => {
  for (const bad of [{ pricePlan: { soldOut: true } }, { eventEndDate: "2026-12-01" }, { price: 0 }]) {
    assert.strictEqual(buildCatalog([{ ...listing, ...bad }], intent, config, new Date("2026-12-20T04:30:00Z")), null);
  }
  assert.strictEqual(buildCatalog([listing], { category: { descriptor: { code: "FOOD_DINING" } } }, config, new Date("2026-12-20T04:30:00Z")), null);
});

test("experiences and events have their own categories, and monuments are not offered", () => {
  const event = { ...listing, id: 8, kind: "events" };
  const both = (code) => buildCatalog([listing, event], code ? { category: { descriptor: { code } } } : {}, config, new Date("2026-12-20T04:30:00Z"));
  assert.deepStrictEqual(both().providers[0].categories.map((c) => [c.descriptor.code, c.parent_category_id]), [["CULTURE_HERITAGE", undefined], ["EXPERIENCE", "C0"], ["EVENTS_WORKSHOPS", "C0"]]);
  const { locations, time } = both().providers[0];
  assert.strictEqual(locations[0].descriptor.short_desc, "Kamrup");
  assert.strictEqual(locations[0].descriptor.images[0].url, "https://api.example.com/api/partner/files/a");
  assert.match(time.range.start, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.deepStrictEqual(both().tags.find((t) => t.descriptor.code === "BPP_TERMS").list.map((e) => e.descriptor.code), ["STATIC_TERMS"]);
  assert.deepStrictEqual(both("EVENTS_WORKSHOPS").providers[0].items.map((i) => i.id), ["L8", "L8-adult", "L8-child"]);
  assert.deepStrictEqual(both("EXPERIENCE").providers[0].locations.map((l) => l.id), ["L7"]);
  for (const code of ["CULTURE_HERITAGE", "MONUMENT_HISTORICAL_SITE", "MUSEUM_GALLERIES"]) assert.strictEqual(both(code), null);
});

test("each listing has a fulfillment for each day, with the time range of its visit", () => {
  const event = { ...listing, id: 8, kind: "events", eventStartDate: "2027-03-18", eventEndDate: "2027-03-31" };
  const provider = buildCatalog([listing, event], {}, config, new Date("2026-12-20T04:30:00Z")).providers[0];
  const experiences = provider.fulfillments.filter((f) => f.id.startsWith("F7-")), festival = provider.fulfillments.filter((f) => f.id.startsWith("F8-"));
  const experience = experiences[0];
  // an experience with no days asked: the next days, from today (20 Dec in India is 19 Dec 18:30 to 20 Dec 18:29:59 UTC)
  assert.strictEqual(experiences.length, 14);
  assert.deepStrictEqual(provider.items.find((i) => i.id === "L7-adult").fulfillment_ids.slice(0, 2), ["F7-20261220", "F7-20261221"]);
  assert.deepStrictEqual(experience.stops[0].time.range, { start: "2026-12-19T18:30:00.000Z", end: "2026-12-20T18:29:59.000Z" });
  // an event: each of its days
  assert.strictEqual(festival.length, 14);
  assert.deepStrictEqual(festival[0].stops[0].time.range, { start: "2027-03-17T18:30:00.000Z", end: "2027-03-18T18:29:59.000Z" });
  assert.strictEqual(festival[13].id, "F8-20270331");
});

test("more listings than a page holds are sent as a header with no items, then each page with its items", () => {
  const { buildCatalogPages } = require("../src/catalog/build");
  const listings = [7, 8, 9].map((id) => ({ ...listing, id }));
  const now = new Date("2026-12-20T04:30:00Z");
  assert.strictEqual(buildCatalogPages(listings, intent, { ...config, catalogPageSize: 5 }, now).length, 1);
  const pages = buildCatalogPages(listings, intent, { ...config, catalogPageSize: 2 }, now, null, "P-1");
  assert.strictEqual(pages.length, 3);
  assert.strictEqual(pages[0].providers[0].items, undefined);
  assert.deepStrictEqual(pages.slice(1).map((p) => p.providers[0].items.filter((i) => !i.parent_item_id).map((i) => i.id)), [["L7", "L8"], ["L9"]]);
  const pagination = (page) => Object.fromEntries(page.tags.find((t) => t.descriptor.code === "PAGINATION").list.map((e) => [e.descriptor.code, e.value]));
  assert.deepStrictEqual(pagination(pages[0]), { PAGINATION_ID: "P-1", MAX_PAGE_NUMBER: "2" });
  assert.deepStrictEqual(pagination(pages[2]), { PAGINATION_ID: "P-1", CURRENT_PAGE_NUMBER: "2", MAX_PAGE_NUMBER: "2" });
  assert.strictEqual(new Set(pages.map((p) => p.providers[0].id)).size, 1);
});
