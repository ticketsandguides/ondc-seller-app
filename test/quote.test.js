const test = require("node:test");
const assert = require("node:assert");
const { readSelection, quoteFrom } = require("../src/orders/quote");
const { offerMessage } = require("../src/orders/orderMessage");

const now = new Date("2026-12-20T10:00:00Z");
const item = (id, count) => ({ id, quantity: { selected: { count } } });
const order = (items, date) => ({ provider: { id: "TAG" }, items, ...(date ? { fulfillments: [{ stops: [{ time: { timestamp: `${date}T09:00:00Z` } }] }] } : {}) });
const offer = { ok: true, title: "Festival", visitDate: "2027-01-11", unitPrice: { adult: 2750, child: 385 }, total: 6179.25 };

test("the selection becomes TAG's request", () => {
  const { selection } = readSelection(order([item("L7-adult", 2), item("L7-child", 1)], "2027-01-11"));
  assert.deepStrictEqual(selection, { listingId: 7, visitDate: "2027-01-11", timeSlot: null, adults: 2, children: 1 });
});

test("the quote is TAG's price, with what is above the tickets shown as tax", () => {
  const { quote } = quoteFrom({ listingId: 7, adults: 2, children: 1 }, offer, now);
  assert.deepStrictEqual(quote.lines.map((l) => [l.ticketType, l.unitPrice, l.lineAmount]), [["ADULT", "2750.00", "5500.00"], ["CHILD", "385.00", "385.00"]]);
  const shown = offerMessage(quote).order.quote;
  assert.strictEqual(shown.price.value, "6179.25");
  assert.strictEqual(shown.breakup.find((b) => b.title === "TAX").price.value, "294.25");
});

test("unknown items, bad quantities and TAG's refusals get ONDC codes", () => {
  const code = (o) => readSelection(o).error?.code;
  assert.strictEqual(code(order([item("X99", 1)])), "93202");
  assert.strictEqual(code(order([item("L7-adult", 1), item("L8-adult", 1)])), "93202");
  for (const count of [0, 11, 1.5, "2"]) assert.strictEqual(code(order([item("L7-adult", count)])), "93203");
  assert.strictEqual(code(order([item("L7-adult", 1), item("L7-adult", 1)])), "93203");
  for (const [reason, expected] of [["date", "93204"], ["unavailable", "93202"]]) {
    assert.strictEqual(quoteFrom({ listingId: 7, adults: 1, children: 0 }, { ok: false, reason }, now).error.code, expected);
  }
});
