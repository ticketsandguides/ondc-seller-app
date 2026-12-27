const test = require("node:test");
const assert = require("node:assert");
const { istDay, startOfDay, endOfDay } = require("../src/orders/visitTime");
const { offerMessage } = require("../src/orders/orderMessage");
const { readSelection } = require("../src/orders/quote");

test("a visit day is sent in UTC and read back as the same day in India", () => {
  assert.strictEqual(startOfDay("2027-01-20"), "2027-01-19T18:30:00.000Z");
  assert.strictEqual(endOfDay("2027-01-20"), "2027-01-20T18:29:59.000Z");
  for (const sent of ["2027-01-20", "2027-01-19T18:30:00.000Z", "2027-01-20T09:00:00.000Z", "2027-01-20T00:00:00+05:30"]) assert.strictEqual(istDay(sent), "2027-01-20", sent);
  assert.strictEqual(istDay("not a time"), "");
});

test("the time we send in select can be sent back by the buyer app and means the same day", () => {
  const quote = { visitDate: "2027-01-20", validFor: "PT15M", totalAmount: "30", lines: [{ catalogItemId: "L7-adult", listingId: 7, title: "Tour", ticketType: "ADULT", quantity: 1, unitPrice: "30", cancelledQuantity: 0 }] };
  const fulfillment = offerMessage(quote).order.fulfillments[0];
  assert.strictEqual(fulfillment.id, "F7-20270120");
  assert.deepStrictEqual(fulfillment.stops[0].time.range, { start: "2027-01-19T18:30:00.000Z", end: "2027-01-20T18:29:59.000Z" });
  const echoed = { provider: { id: "TAG" }, items: [{ id: "L7-adult", quantity: { selected: { count: 1 } } }], fulfillments: [fulfillment] };
  assert.strictEqual(readSelection(echoed).selection.visitDate, "2027-01-20");
});
