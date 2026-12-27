// The real handlers together, from select to cancel, with memory in place of the database.
const test = require("node:test");
const assert = require("node:assert");
const { createActions } = require("../src/actions");

/** TAG's seller API, keeping one booking */
function tagFake() {
  const bookings = [];
  return {
    bookings,
    async quote({ adults = 0, children = 0 }) { return { ok: true, title: "Festival", visitDate: "2027-01-20", unitPrice: { adult: 1000, child: 350 }, total: adults * 1000 + children * 350 }; },
    async book(b) { bookings.push({ ...b, left: b.adults + b.children }); return { ok: true, bookingId: "EVNT-1", qrPayload: "TAG1:EVNT-1:signature" }; },
    async reduce(orderId, remaining) { bookings[0].left = remaining; return { ok: true }; },
  };
}
const context = { transaction_id: "t1", message_id: "m1", bap_id: "buyer.example.com" };

function repositories() {
  let quote = null, order = null;
  return {
    quotes: {
      async saveQuote(c, q) { quote = { ...q, quoteId: "q1" }; },
      async latestQuote() { return quote; },
    },
    orders: {
      async findByTransaction() { return order; },
      async findById(c, id) { return order && order.orderId === id && c.bap_id === context.bap_id ? order : null; },
      async createOrder(c, created) {
        order ||= { ...created, status: "ACTIVE", cancellations: [], createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z", lines: created.lines.map((l) => ({ ...l, cancelledQuantity: 0 })) };
        return order;
      },
      async changeOrder(c, id, reason, decide) {
        const current = await this.findById(c, id);
        if (!current) return { order: null };
        const plan = (await decide(current))?.cancellation;
        if (plan) {
          for (const line of plan.lines) current.lines.find((l) => l.catalogItemId === line.catalogItemId).cancelledQuantity += line.quantity;
          current.cancellations.push({ feeAmount: plan.feeAmount, refundAmount: plan.refundAmount });
          if (plan.cancelsOrder) current.status = "CANCELLED";
        }
        return { order: current };
      },
      async saveRatings() {},
    },
  };
}

const items = [{ id: "L7-adult", quantity: { selected: { count: 2 } } }, { id: "L7-child", quantity: { selected: { count: 1 } } }];
const billing = { name: "Asha", email: "asha@example.com" };

test("a purchase from select to cancellation", async () => {
  const tag = tagFake();
  const actions = createActions({ supportEmail: "help@example.com", supportUrl: "https://example.com", approvedBuyerApps: [] }, repositories(), { tag });
  assert.ok(Object.entries(actions).every(([name, handler]) => name === "track" || typeof handler === "function"));
  const run = (action, message) => actions[action]({ context, message });
  const order = { provider: { id: "TAG" }, items };

  assert.strictEqual((await run("select", { order })).message.order.quote.price.value, "2350.00");
  assert.strictEqual((await run("init", { order: { ...order, billing } })).message.order.payments[0].status, "NOT_PAID");

  const paid = { ...order, billing, payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "pay-1", amount: "2350.00" } }] };
  const confirmed = (await run("confirm", { order: paid })).message.order;
  assert.strictEqual(confirmed.status, "ACTIVE");
  assert.ok(confirmed.fulfillments[0].stops[0].authorization.token.length > 100);
  const stop = confirmed.fulfillments[0].stops[0];
  assert.strictEqual(stop.id, "1");
  assert.match(stop.time.timestamp, /Z$/);
  assert.match(stop.authorization.valid_from, /Z$/);
  assert.match(stop.authorization.valid_to, /Z$/);
  assert.strictEqual(stop.instructions.additional_desc.url, "https://example.com");
  assert.strictEqual(confirmed.fulfillments[0].agent.organization.contact.email, "help@example.com");
  assert.strictEqual((await run("confirm", { order: paid })).message.order.id, confirmed.id);
  assert.deepStrictEqual(tag.bookings.map((b) => [b.orderId, b.adults, b.children, b.paidAmount]), [[confirmed.id, 2, 1, 2350]], "booked in TAG once");

  const stranger = await actions.status({ context: { ...context, bap_id: "other.example.com" }, message: { order_id: confirmed.id } });
  assert.strictEqual(stranger.error.code, "93208");

  const update = (code) => run("update", { update_target: "order.items", order: { cancellation: { reason: { id: "1", descriptor: { code } } }, items: [{ id: "L7-child", quantity: { selected: { count: 0 } } }] } });
  assert.strictEqual((await update("SOFT_CANCEL")).message.order.status, "SOFT_CANCEL");
  assert.strictEqual((await run("status", { order_id: confirmed.id })).message.order.quote.price.value, "2350.00", "a soft cancel changes nothing");
  assert.strictEqual(tag.bookings[0].left, 3);
  assert.strictEqual((await update("CONFIRM_CANCEL")).message.order.status, "ACTIVE");
  assert.strictEqual(tag.bookings[0].left, 2);

  const cancelled = (await run("cancel", { order_id: confirmed.id, descriptor: { code: "CONFIRM_CANCEL" } })).message.order;
  assert.strictEqual(cancelled.status, "CANCELLED");
  assert.strictEqual(tag.bookings[0].left, 0);
  assert.strictEqual(cancelled.fulfillments[0].stops[0].authorization.status, "VOID");
  assert.strictEqual((await run("cancel", { order_id: confirmed.id, descriptor: { code: "CONFIRM_CANCEL" } })).error.code, "93207");

  assert.strictEqual(await run("rating", { order_id: confirmed.id, ratings: [{ rating_category: "FULFILLMENT", id: "F1", value: "4" }] }), null, "a good rating gets no on_rating");
  assert.strictEqual((await run("rating", { order_id: confirmed.id, ratings: [{ rating_category: "FULFILLMENT", id: "F1", value: "9" }] })).error.code, "31002");
  assert.strictEqual((await run("rating", { order_id: "NOPE", ratings: [] })).error.code, "93208");
  assert.strictEqual((await run("support", { support: { ref_id: confirmed.id } })).message.support.email, "help@example.com");
});

test("when buyer apps are listed, others cannot book", async () => {
  const tag = tagFake();
  const actions = createActions({ approvedBuyerApps: ["someone-else.example.com"] }, repositories(), { tag });
  const reply = await actions.confirm({ context, message: { order: { provider: { id: "TAG" }, items, billing } } });
  assert.strictEqual(reply.error.code, "31002");
  assert.strictEqual(tag.bookings.length, 0);
});
