const test = require("node:test");
const assert = require("node:assert");
const { buildCatalog } = require("../src/catalog/build");
const { clockOf, istClock, atClock, slotWindow, durationMinutes, addDays } = require("../src/orders/visitTime");
const { readFulfillmentId, fulfillmentId } = require("../src/orders/fulfillmentIds");
const { readSelection, quoteFrom } = require("../src/orders/quote");
const { offerMessage } = require("../src/orders/orderMessage");

const config = { publicSiteApiUrl: "https://example.test", termsUrl: "https://example.test/terms", maxFulfillmentDays: 14 };
const tour = { id: 9, kind: "experiences", title: "Tea Walk", price: 1000, childPrice: 500, platformFeeMode: "FROM_TOTAL", timeSlots: ["9:00 AM", "2:30 PM", "late"] };
const at = new Date("2026-12-20T04:30:00Z"); // 10:00 on 20 Dec in India
const asking = (start, end) => ({ fulfillment: { stops: [{ time: { range: { start, end } } }] } });
const range = (catalog, id) => catalog?.providers[0].fulfillments.find((f) => f.id === id)?.stops[0].time.range;

test("start times, end times and durations are read from the curator's wording", () => {
  assert.strictEqual(clockOf("9:00 AM"), "09:00");
  assert.strictEqual(clockOf("12:00 AM"), "00:00");
  assert.strictEqual(clockOf("2:30 pm"), "14:30");
  assert.strictEqual(clockOf("late"), null);
  assert.deepStrictEqual(slotWindow("9:00 AM - 1:00 PM"), { start: "09:00", end: "13:00" });
  assert.deepStrictEqual(slotWindow("9:00 AM"), { start: "09:00", end: null });
  assert.strictEqual(slotWindow("late"), null);
  for (const [text, minutes] of [["2 hours", 120], ["4 hrs", 240], ["1.5 hours", 90], ["90 minutes", 90], ["2h 30m", 150], ["Full day", null], ["jhjkkjh 10 am", null], [null, null]]) assert.strictEqual(durationMinutes(text), minutes, text);
  assert.strictEqual(istClock("2027-01-20T09:00:00.000Z"), "14:30");
  assert.strictEqual(atClock("2027-01-20", "14:30"), "2027-01-20T09:00:00.000Z");
  assert.strictEqual(addDays("2026-12-31", 1), "2027-01-01");
});

test("a fulfillment id names the day and the start time", () => {
  assert.strictEqual(fulfillmentId(9, "09:00", "2027-03-25"), "F9-0900-20270325");
  assert.strictEqual(fulfillmentId(9, null, "2027-03-25"), "F9-20270325");
  assert.deepStrictEqual(readFulfillmentId("F9-1430-20270325"), { clock: "14:30", day: "2027-03-25" });
  assert.deepStrictEqual(readFulfillmentId("F9-20270325"), { clock: null, day: "2027-03-25" });
  assert.strictEqual(readFulfillmentId("nonsense"), null);
});

test("each day asked for has a fulfillment, and a start time already gone today is not offered for today", () => {
  const today = buildCatalog([tour], {}, config, at).providers[0];
  assert.deepStrictEqual(today.fulfillments.map((f) => f.id).slice(0, 3), ["F9-1430-20261220", "F9-0900-20261221", "F9-1430-20261221"]);
  const later = buildCatalog([tour], asking("2026-12-22T00:00:00+05:30", "2026-12-23T23:59:59+05:30"), config, at).providers[0];
  assert.deepStrictEqual(later.fulfillments.map((f) => f.id), ["F9-0900-20261222", "F9-1430-20261222", "F9-0900-20261223", "F9-1430-20261223"]);
  assert.deepStrictEqual(later.items.find((i) => i.id === "L9-child").fulfillment_ids, later.fulfillments.map((f) => f.id));
  // no end time or duration: the window runs to the end of that day
  assert.deepStrictEqual(range({ providers: [later] }, "F9-0900-20261222"), { start: "2026-12-22T03:30:00.000Z", end: "2026-12-22T18:29:59.000Z" });
});

test("a window ends at the end time written, else at the start plus the duration, else at the end of the day", () => {
  const ask = asking("2026-12-22T00:00:00+05:30", "2026-12-22T23:59:59+05:30");
  const stated = { ...tour, timeSlots: ["9:00 AM - 1:00 PM"], duration: "2 hours" };
  assert.deepStrictEqual(range(buildCatalog([stated], ask, config, at), "F9-0900-20261222"), { start: "2026-12-22T03:30:00.000Z", end: "2026-12-22T07:30:00.000Z" });
  const counted = { ...tour, timeSlots: ["9:00 AM"], duration: "4 hours" };
  assert.deepStrictEqual(range(buildCatalog([counted], ask, config, at), "F9-0900-20261222"), { start: "2026-12-22T03:30:00.000Z", end: "2026-12-22T07:30:00.000Z" });
  const open = { ...tour, timeSlots: [], duration: "4 hours" };
  assert.deepStrictEqual(range(buildCatalog([open], ask, config, at), "F9-20261222"), { start: "2026-12-21T18:30:00.000Z", end: "2026-12-22T18:29:59.000Z" });
});

test("a listing's own length and an event's opening hours decide the window", () => {
  const ask = asking("2026-12-22T00:00:00+05:30", "2026-12-22T23:59:59+05:30");
  const exact = { ...tour, timeSlots: ["9:00 AM"], durationMinutes: 150, duration: "Half Day (4–6 hrs)" };
  assert.deepStrictEqual(range(buildCatalog([exact], ask, config, at), "F9-0900-20261222"), { start: "2026-12-22T03:30:00.000Z", end: "2026-12-22T06:00:00.000Z" });
  const festival = { ...tour, id: 8, kind: "events", timeSlots: [], dailyHours: { open: "10:00", close: "21:00", minutes: 660 }, eventStartDate: "2026-12-22", eventEndDate: "2026-12-22" };
  assert.deepStrictEqual(range(buildCatalog([festival], ask, config, at), "F8-20261222"), { start: "2026-12-22T04:30:00.000Z", end: "2026-12-22T15:30:00.000Z" });
  const withSlots = { ...festival, timeSlots: ["10:00 AM", "4:00 PM"] };
  assert.deepStrictEqual(range(buildCatalog([withSlots], ask, config, at), "F8-1600-20261222"), { start: "2026-12-22T10:30:00.000Z", end: "2026-12-22T15:30:00.000Z" });
});

test("only the days the buyer asked for are offered, for experiences and events, up to the most days set", () => {
  const event = { ...tour, id: 8, kind: "events", timeSlots: [], eventStartDate: "2027-03-18", eventEndDate: "2027-03-31" };
  const noSlots = { ...tour, id: 7, timeSlots: [] };
  const ids = (catalog) => catalog.providers[0].fulfillments.map((f) => f.id);
  assert.deepStrictEqual(ids(buildCatalog([noSlots], asking("2027-01-10T00:00:00+05:30", "2027-01-12T00:00:00+05:30"), config, at)), ["F7-20270110", "F7-20270111", "F7-20270112"]);
  assert.strictEqual(buildCatalog([event], asking("2027-01-10T00:00:00+05:30", "2027-01-12T00:00:00+05:30"), config, at), null);
  assert.deepStrictEqual(ids(buildCatalog([event], asking("2027-03-29T00:00:00+05:30", "2027-04-10T00:00:00+05:30"), config, at)), ["F8-20270329", "F8-20270330", "F8-20270331"]);
  assert.strictEqual(buildCatalog([event], asking("2026-12-01T00:00:00+05:30", "2026-12-05T00:00:00+05:30"), config, at), null);
  assert.strictEqual(buildCatalog([noSlots], asking("2027-01-01T00:00:00+05:30", "2027-03-01T00:00:00+05:30"), { ...config, maxFulfillmentDays: 5 }, at).providers[0].fulfillments.length, 5);
});

test("only the days TAG says are open are offered", () => {
  const noSlots = { ...tour, id: 7, timeSlots: [] };
  const ask = asking("2027-01-10T00:00:00+05:30", "2027-01-16T00:00:00+05:30");
  const mondays = { 7: ["2027-01-11"] };
  assert.deepStrictEqual(buildCatalog([noSlots], ask, config, at, mondays).providers[0].fulfillments.map((f) => f.id), ["F7-20270111"]);
  assert.strictEqual(buildCatalog([noSlots], ask, config, at, {}), null);
});

test("the day and start time chosen travel from select to the order", () => {
  const sent = { provider: { id: "TAG" }, items: [{ id: "L9-adult", quantity: { selected: { count: 2 } }, fulfillment_ids: ["F9-1430-20270120"] }],
    fulfillments: [{ id: "F9-1430-20270120", stops: [{ time: { timestamp: "2027-01-20T09:00:00.000Z" } }] }] };
  const { selection } = readSelection(sent);
  assert.deepStrictEqual(selection, { listingId: 9, visitDate: "2027-01-20", timeSlot: "14:30", adults: 2, children: 0 });
  const { quote } = quoteFrom(selection, { ok: true, title: "Tea Walk", visitDate: "2027-01-20", visitTime: "14:30", unitPrice: { adult: 1000, child: 500 }, total: 2000 }, new Date("2026-12-20T10:00:00Z"));
  const reply = offerMessage(quote).order;
  assert.strictEqual(reply.fulfillments[0].id, "F9-1430-20270120");
  assert.deepStrictEqual(reply.items[0].fulfillment_ids, ["F9-1430-20270120"]);
  assert.strictEqual(reply.fulfillments[0].stops[0].time.timestamp, "2027-01-20T09:00:00.000Z");
});
