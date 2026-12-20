const test = require("node:test");
const assert = require("node:assert");
const { priceSelection } = require("../src/orders/quote");

const now = new Date("2026-12-20T10:00:00Z");
const listings = [{ id: 7, title: "Festival", price: 2500, childPrice: 350, platformFeeMode: "ON_TOP", platformFeeRate: 10, eventStartDate: "2027-01-10", eventEndDate: "2027-01-12" }];
const item = (id, count) => ({ id, quantity: { selected: { count } } });
const order = (items, date) => ({ provider: { id: "TAG" }, items, ...(date ? { fulfillments: [{ stops: [{ time: { timestamp: `${date}T09:00:00Z` } }] }] } : {}) });

test("the total is the sum of the catalogue prices", () => {
  const { quote } = priceSelection(listings, order([item("L7-adult", 2), item("L7-child", 1)], "2027-01-11"), now);
  assert.strictEqual(quote.totalAmount, "5885.00");
  assert.deepStrictEqual(quote.lines.map((l) => [l.ticketType, l.unitPrice, l.lineAmount]), [["ADULT", "2750.00", "5500.00"], ["CHILD", "385.00", "385.00"]]);
});

test("unknown items, bad quantities and wrong dates are refused with ONDC codes", () => {
  const code = (o) => priceSelection(listings, o, now).error?.code;
  assert.strictEqual(code(order([item("L99-adult", 1)])), "93202");
  for (const count of [0, 11, 1.5, "2"]) assert.strictEqual(code(order([item("L7-adult", count)])), "93203");
  assert.strictEqual(code(order([item("L7-adult", 1), item("L7-adult", 1)])), "93203");
  for (const date of ["2026-01-01", "2027-02-01"]) assert.strictEqual(code(order([item("L7-adult", 1)], date)), "93204");
});
