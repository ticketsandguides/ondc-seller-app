const test = require("node:test");
const assert = require("node:assert");
const { refundTerms } = require("../src/orders/cancellationPolicy");
const { planCancellation, keepNone } = require("../src/orders/cancellation");
const { checkConfirmation } = require("../src/orders/confirmation");
const { quoteOf } = require("../src/orders/orderMessage");

const now = new Date("2026-12-20T10:00:00Z");
const lines = [
  { catalogItemId: "L7-adult", listingId: 7, title: "Festival", ticketType: "ADULT", quantity: 2, cancelledQuantity: 0, unitPrice: "1000.00" },
  { catalogItemId: "L7-child", listingId: 7, title: "Festival", ticketType: "CHILD", quantity: 1, cancelledQuantity: 0, unitPrice: "385.00" },
];
const order = { status: "ACTIVE", visitDate: "2027-01-20", lines };

test("refunds follow the website: all, half, nothing, closed", () => {
  const share = (date) => refundTerms(date, now).refundShare;
  assert.deepStrictEqual([share("2027-01-20"), share("2026-12-25"), share("2026-12-22"), share(null)], [1, 0.5, 0, 0.5]);
  assert.strictEqual(refundTerms("2026-12-20", now).open, false);
});

test("cancelling everything, or some tickets", () => {
  const all = planCancellation(order, keepNone(order), now).cancellation;
  assert.deepStrictEqual([all.refundAmount, all.feeAmount, all.cancelsOrder], ["2385.00", "0.00", true]);
  const one = planCancellation({ ...order, visitDate: "2026-12-25" }, new Map([["L7-adult", 1]]), now).cancellation;
  assert.deepStrictEqual([one.refundAmount, one.feeAmount, one.cancelsOrder], ["500.00", "500.00", false]);
});

test("impossible cancellations are refused", () => {
  const code = (o, keep) => planCancellation(o, keep, now).error?.code;
  assert.strictEqual(code({ ...order, visitDate: "2026-12-20" }, keepNone(order)), "93206");
  for (const keep of [new Map(), new Map([["L7-adult", 2]]), new Map([["L7-adult", 3]]), new Map([["L9-adult", 0]]), new Map([["L7-adult", undefined]])]) {
    assert.strictEqual(code(order, keep), "93207");
  }
  assert.strictEqual(code({ ...order, status: "CANCELLED" }, keepNone(order)), "93207");
});

test("the price left after a cancellation is what remains plus the charge", () => {
  const quote = quoteOf([{ ...lines[0], cancelledQuantity: 1 }, lines[1]], [{ feeAmount: "500.00" }]);
  assert.strictEqual(quote.price.value, "1885.00");
});

test("GST is refunded with the tickets it was charged on", () => {
  const paid = { ...order, paidAmount: "2504.25" };
  const all = planCancellation(paid, keepNone(paid), now).cancellation;
  assert.strictEqual(all.refundAmount, "2504.25");
  assert.strictEqual(quoteOf(lines, [], undefined, paid.paidAmount).price.value, "2504.25");
  assert.strictEqual(quoteOf(lines.map((l) => ({ ...l, cancelledQuantity: l.quantity })), [{ feeAmount: "0.00" }], undefined, paid.paidAmount).price.value, "0.00");
});

test("confirm needs a live quote for the same tickets, paid in full", () => {
  const quote = { totalAmount: "2385.00", validUntil: new Date("2026-12-20T10:10:00Z"), lines };
  const request = (over = {}) => ({
    billing: { name: "Asha", phone: "+919800000000" },
    items: [{ id: "L7-adult", quantity: { selected: { count: 2 } } }, { id: "L7-child", quantity: { selected: { count: 1 } } }],
    payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "pay-1", amount: "2385" } }],
    ...over,
  });
  assert.strictEqual(checkConfirmation(request(), quote, now).confirmation.paidAmount, "2385.00");
  const refused = (r, q = quote, at = now) => assert.ok(checkConfirmation(r, q, at).error);
  refused(request(), null);
  refused(request(), quote, new Date("2026-12-20T10:11:00Z"));
  refused(request({ items: [{ id: "L7-adult", quantity: { selected: { count: 1 } } }] }));
  refused(request({ billing: { name: "Asha" } }));
  refused(request({ payments: [{ status: "NOT_PAID", collected_by: "BAP", params: { transaction_id: "x", amount: "2385" } }] }));
  refused(request({ payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "x", amount: "1" } }] }));
});
