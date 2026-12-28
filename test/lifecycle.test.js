// The real handlers together, from select to cancel, with memory in place of the database.
const test = require("node:test");
const assert = require("node:assert");
const { createActions } = require("../src/actions");

/** TAG's seller API, keeping one booking */
function tagFake() {
  const bookings = [];
  return {
    bookings,
    async quote({ adults = 0, children = 0 }) { return { ok: true, title: "Festival", place: { name: "Kaziranga Park", address: "Golaghat, Assam", image: "/uploads/park.jpg" }, visitDate: "2027-01-20", unitPrice: { adult: 1000, child: 350 }, total: adults * 1000 + children * 350 }; },
    async book(b) { bookings.push({ ...b, left: b.adults + b.children }); return { ok: true, bookingId: "EVNT-1", qrPayload: "TAG1:EVNT-1:signature" }; },
    async reduce(orderId, remaining) { bookings[0].left = remaining; return { ok: true }; },
  };
}
const context = { transaction_id: "t1", message_id: "m1", bap_id: "buyer.example.com" };

function repositories() {
  let quote = null, order = null, attached = null;
  const issued = new Set(["11111111-1111-4111-8111-111111111111"]);
  return {
    forms: {
      async attach(c, id) { if (!issued.has(id)) return false; attached = { name: "Meera", age: 34, gender: "Female", email: "meera@example.com", phone: "9876543210" }; return true; },
      async forTransaction() { return attached; },
    },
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
      async markCompleted() { if (order.status !== "ACTIVE") return false; order.status = "COMPLETED"; return true; },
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
  assert.strictEqual((await run("init", { order: { ...order, billing } })).message.order.payments[0].status, "NOT-PAID");

  const paid = { ...order, billing, payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "pay-1", amount: "2350.00" } }] };
  const confirmed = (await run("confirm", { order: paid })).message.order;
  assert.strictEqual(confirmed.status, "ACTIVE");
  assert.ok(confirmed.fulfillments[0].stops[0].authorization.token.length > 100);
  const stop = confirmed.fulfillments[0].stops[0];
  assert.strictEqual(stop.id, "1");
  assert.match(stop.time.range.start, /Z$/);
  assert.match(stop.time.range.end, /Z$/);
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
  assert.strictEqual(cancelled.fulfillments[0].stops[0].authorization.status, "UNCLAIMED");
  assert.strictEqual((await run("cancel", { order_id: confirmed.id, descriptor: { code: "CONFIRM_CANCEL" } })).error.code, "93207");

  assert.strictEqual(await run("rating", { order_id: confirmed.id, ratings: [{ rating_category: "FULFILLMENT", id: "F1", value: "4" }] }), null, "a good rating gets no on_rating");
  assert.strictEqual((await run("rating", { order_id: confirmed.id, ratings: [{ rating_category: "FULFILLMENT", id: "F1", value: "9" }] })).error.code, "31002");
  assert.strictEqual((await run("rating", { order_id: "NOPE", ratings: [] })).error.code, "93208");
  assert.strictEqual((await run("support", { support: { ref_id: confirmed.id } })).message.support.email, "help@example.com");
});

test("the visitor-details form is offered, and the details it collects are who the tickets are booked for", async () => {
  const tag = tagFake();
  const actions = createActions({ supportEmail: "help@example.com", subscriberUrl: "https://seller.example.com", publicSiteApiUrl: "https://dev.example.com", approvedBuyerApps: [] }, repositories(), { tag });
  const run = (action, message) => actions[action]({ context, message });
  const order = { provider: { id: "TAG" }, items };

  const offered = (await run("select", { order })).message.order.items;
  const [parent, ...tickets] = offered;
  assert.deepStrictEqual([parent.id, parent.descriptor.code, parent.xinput], ["L7", "ABSTRACT", undefined], "the experience itself comes first, without a form");
  assert.ok(tickets.every((item) => item.parent_item_id === parent.id && item.xinput.form.url === "https://seller.example.com/forms/visitor-details" && item.xinput.form.id === "tag-visitor-details" && item.xinput.required));

  const reply = (await run("select", { order })).message.order;
  assert.deepStrictEqual(reply.provider.locations[0].descriptor.name, "Kaziranga Park", "the buyer app is told where the visit is");
  assert.strictEqual(reply.provider.locations[0].descriptor.short_desc, "Golaghat, Assam");
  assert.match(reply.provider.locations[0].descriptor.images[0].url, /\/uploads\/park\.jpg$/);
  assert.ok(reply.items.every((item) => item.location_ids[0] === reply.provider.locations[0].id));

  const answered = items.map((item) => ({ ...item, xinput: { form: { id: "tag-visitor-details" }, form_response: { status: "SUCCESS", submission_id: "11111111-1111-4111-8111-111111111111" } } }));
  assert.strictEqual((await run("select", { order: { ...order, items: answered } })).message.order.quote.price.value, "2350.00");
  const forged = answered.map((item) => ({ ...item, xinput: { ...item.xinput, form_response: { status: "SUCCESS", submission_id: "22222222-2222-4222-8222-222222222222" } } }));
  assert.strictEqual((await run("select", { order: { ...order, items: forged } })).error.code, "30004", "a submission we never issued is refused");

  await run("init", { order: { ...order, billing } });
  const paid = { ...order, billing, payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "pay-2", amount: "2350.00" } }] };
  await run("confirm", { order: paid });
  assert.deepStrictEqual(tag.bookings[0].contact, { name: "Meera", age: 34, gender: "Female", email: "meera@example.com", phone: "9876543210" });
});

test("when buyer apps are listed, others cannot book", async () => {
  const tag = tagFake();
  const actions = createActions({ approvedBuyerApps: ["someone-else.example.com"] }, repositories(), { tag });
  const reply = await actions.confirm({ context, message: { order: { provider: { id: "TAG" }, items, billing } } });
  assert.strictEqual(reply.error.code, "31002");
  assert.strictEqual(tag.bookings.length, 0);
});

test("a certification buyer app's order is confirmed as booked and found completed by a status call on the day booked", async () => {
  const repos = repositories();
  const actions = createActions({ supportEmail: "help@example.com", supportUrl: "https://example.com", approvedBuyerApps: [], certificationBuyerApps: [context.bap_id] }, repos, { tag: tagFake() });
  const run = (action, message) => actions[action]({ context, message });
  const order = { provider: { id: "TAG" }, items };
  await run("select", { order });
  await run("init", { order: { ...order, billing } });
  const paid = { ...order, billing, payments: [{ status: "PAID", collected_by: "BAP", params: { transaction_id: "pay-1", amount: "2350.00" } }] };
  const confirmed = (await run("confirm", { order: paid })).message.order;
  assert.strictEqual(confirmed.status, "ACTIVE");
  assert.strictEqual((await run("status", { order_id: confirmed.id })).message.order.status, "ACTIVE", "the day booked has not come");
  (await repos.orders.findByTransaction()).visitDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const status = (await run("status", { order_id: confirmed.id })).message.order;
  assert.strictEqual(status.status, "COMPLETED");
  assert.strictEqual(status.fulfillments[0].state.descriptor.code, "COMPLETED");
  assert.strictEqual(status.fulfillments[0].stops.find((x) => x.authorization).authorization.status, "CLAIMED");
});

test("a certification buyer app searching for a category TAG does not list is answered with what TAG offers", async () => {
  const { createSearch } = require("../src/actions/search");
  const listing = { id: 7, title: "Festival", price: 100, kind: "experiences", fulfillmentsOffered: [] };
  const fetchListings = async () => [listing];
  const tag = { openDays: async () => ({ 7: ["2999-01-01"] }) };
  const intent = { category: { descriptor: { code: "CULTURE_HERITAGE" } }, fulfillment: { stops: [{ type: "START", time: { range: { start: "2999-01-01T00:00:00.000Z", end: "2999-01-01T23:00:00.000Z" } } }] } };
  const base = { publicSiteApiUrl: "https://api.example.com", termsUrl: "https://example.com/terms", maxFulfillmentDays: 14 };
  const message = { intent };
  assert.strictEqual(await createSearch({ ...base, certificationBuyerApps: [] }, tag, fetchListings)({ context: { bap_id: "workbench.ondc.tech" }, message }), null);
  const answer = await createSearch({ ...base, certificationBuyerApps: ["workbench.ondc.tech"] }, tag, fetchListings)({ context: { bap_id: "workbench.ondc.tech" }, message });
  assert.deepStrictEqual(answer.message.catalog.providers[0].items.map((i) => i.id), ["L7", "L7-adult"]);
});
