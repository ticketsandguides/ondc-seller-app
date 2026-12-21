const test = require("node:test");
const assert = require("node:assert");
const { buildCatalog } = require("../src/catalog/build");
const { clockOf, istClock, atClock } = require("../src/orders/visitTime");
const { clockOfFulfillment, fulfillmentId } = require("../src/orders/fulfillmentIds");
const { readSelection, quoteFrom } = require("../src/orders/quote");
const { offerMessage } = require("../src/orders/orderMessage");

const config = { publicSiteApiUrl: "https://example.test", termsUrl: "https://example.test/terms" };
const tour = { id: 9, kind: "experiences", title: "Tea Walk", price: 1000, childPrice: 500, platformFeeMode: "FROM_TOTAL", timeSlots: ["9:00 AM", "2:30 PM", "late"] };

test("start times are read from the curator's wording", () => {
  assert.strictEqual(clockOf("9:00 AM"), "09:00");
  assert.strictEqual(clockOf("12:00 AM"), "00:00");
  assert.strictEqual(clockOf("12:15 PM"), "12:15");
  assert.strictEqual(clockOf("2:30 pm"), "14:30");
  assert.strictEqual(clockOf("late"), null);
  assert.strictEqual(istClock("2027-01-20T09:00:00.000Z"), "14:30");
  assert.strictEqual(atClock("2027-01-20", "14:30"), "2027-01-20T09:00:00.000Z");
  assert.strictEqual(fulfillmentId(9, "09:00"), "F9-0900");
  assert.strictEqual(fulfillmentId(9, null), "F9");
  assert.strictEqual(clockOfFulfillment("F9-1430"), "14:30");
  assert.strictEqual(clockOfFulfillment("F9"), null);
});

const at = new Date("2026-12-20T04:30:00Z"); // 10:00 on 20 Dec in India
const asking = (start, end) => ({ fulfillment: { stops: [{ time: { range: { start, end } } }] } });

test("a listing with start times has one fulfillment for each, and a start time already gone today is not offered for today", () => {
  const today = buildCatalog([tour], {}, config, at).providers[0];
  assert.deepStrictEqual(today.fulfillments.map((f) => f.id), ["F9-1430"]);
  assert.deepStrictEqual(today.items.find((i) => i.id === "L9-adult").fulfillment_ids, ["F9-1430"]);
  assert.strictEqual(today.fulfillments[0].stops[0].time.range.start, "2026-12-20T09:00:00.000Z");
  const later = buildCatalog([tour], asking("2026-12-22T00:00:00+05:30", "2026-12-24T23:59:59+05:30"), config, at).providers[0];
  assert.deepStrictEqual(later.fulfillments.map((f) => f.id), ["F9-0900", "F9-1430"]);
  assert.strictEqual(later.fulfillments[0].stops[0].time.range.start, "2026-12-22T03:30:00.000Z");
  assert.strictEqual(later.fulfillments[0].stops[0].time.range.end, "2026-12-24T18:29:59.000Z");
});

test("only the days the buyer asked for are offered, for experiences and events", () => {
  const event = { ...tour, id: 8, kind: "events", timeSlots: [], eventStartDate: "2027-03-18", eventEndDate: "2027-03-31" };
  const noSlots = { ...tour, id: 7, timeSlots: [] };
  const range = (catalog, id) => catalog?.providers[0].fulfillments.find((f) => f.id === id)?.stops[0].time.range;
  assert.deepStrictEqual(range(buildCatalog([noSlots], asking("2027-01-10T00:00:00+05:30", "2027-01-12T00:00:00+05:30"), config, at), "F7"), { start: "2027-01-09T18:30:00.000Z", end: "2027-01-12T18:29:59.000Z" });
  assert.strictEqual(buildCatalog([event], asking("2027-01-10T00:00:00+05:30", "2027-01-12T00:00:00+05:30"), config, at), null);
  assert.deepStrictEqual(range(buildCatalog([event], asking("2027-03-25T00:00:00+05:30", "2027-04-10T00:00:00+05:30"), config, at), "F8"), { start: "2027-03-24T18:30:00.000Z", end: "2027-03-31T18:29:59.000Z" });
  assert.deepStrictEqual(range(buildCatalog([event], asking("2027-03-10T00:00:00+05:30", "2027-03-20T00:00:00+05:30"), config, at), "F8"), { start: "2027-03-17T18:30:00.000Z", end: "2027-03-20T18:29:59.000Z" });
  assert.strictEqual(buildCatalog([event], asking("2026-12-01T00:00:00+05:30", "2026-12-05T00:00:00+05:30"), config, at), null);
});

test("the start time chosen travels from select to the order", () => {
  const sent = { provider: { id: "TAG" }, items: [{ id: "L9-adult", quantity: { selected: { count: 2 } }, fulfillment_ids: ["F9-1430"] }],
    fulfillments: [{ id: "F9-1430", stops: [{ time: { timestamp: "2027-01-20T09:00:00.000Z" } }] }] };
  const { selection } = readSelection(sent);
  assert.deepStrictEqual(selection, { listingId: 9, visitDate: "2027-01-20", timeSlot: "14:30", adults: 2, children: 0 });
  const { quote } = quoteFrom(selection, { ok: true, title: "Tea Walk", visitDate: "2027-01-20", visitTime: "14:30", unitPrice: { adult: 1000, child: 500 }, total: 2000 }, new Date("2026-12-20T10:00:00Z"));
  const reply = offerMessage(quote).order;
  assert.strictEqual(reply.fulfillments[0].id, "F9-1430");
  assert.deepStrictEqual(reply.items[0].fulfillment_ids, ["F9-1430"]);
  assert.strictEqual(reply.fulfillments[0].stops[0].time.timestamp, "2027-01-20T09:00:00.000Z");
});
