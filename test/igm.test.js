// IGM: a complaint from the buyer app to its resolution, with memory in place of the database.
const test = require("node:test");
const assert = require("node:assert");
const { createActions } = require("../src/actions");
const { createOperations } = require("../src/operations/service");

const config = { subscriberId: "seller.example.com", subscriberUrl: "https://seller.example.com", domain: "ONDC:TRV14", country: "IND", supportEmail: "help@example.com", approvedBuyerApps: [] };
const buyerApp = { id: "buyer.example.com", uri: "https://buyer.example.com/ondc", city: "std:080" };
const context = { transaction_id: "11111111-1111-4111-8111-111111111111", message_id: "22222222-2222-4222-8222-222222222222", bap_id: buyerApp.id, bap_uri: buyerApp.uri };
const order = { orderId: "TAG-ORDER-1", status: "ACTIVE", paidAmount: 2350, cancellations: [], buyerApp };

function memory() {
  const stored = new Map(), sent = [];
  const orders = {
    async findById(c, id) { return c.bap_id === buyerApp.id && id === order.orderId ? order : null; },
    async findAnywhere(id) { return id === order.orderId ? order : null; },
  };
  const issues = {
    async findForBuyer(c, id) { const i = stored.get(id); return i && i.buyerApp.id === c.bap_id ? structuredClone(i) : null; },
    async findById(id) { return stored.has(id) ? structuredClone(stored.get(id)) : null; },
    async list() { return [...stored.values()]; },
    async save(issue) { stored.set(issue.issueId, structuredClone({ ...issue, buyerApp })); },
  };
  const messages = { async recordOutgoing(c, action, payload, failure) { sent.push({ context: c, action, payload, failure }); } };
  const send = async (cfg, c, action, payload) => { sent.push({ unsolicited: true, context: c, action, payload }); return payload; };
  return { orders, issues, messages, send, stored, sent };
}

const raise = (id = "ISSUE-1", more = {}) => ({
  id, level: "ISSUE", complainant_id: "buyer-user-1", descriptor: { code: "FLM02", short_desc: "Entry pass not accepted" },
  refs: [{ ref_id: order.orderId, ref_type: "ORDER" }],
  actions: [{ id: "A1", descriptor: { code: "OPEN", short_desc: "Complaint raised" }, updated_at: "2026-12-26T10:00:00.000Z", action_by: buyerApp.id }],
  ...more,
});

test("a complaint is taken up, asked about, offered a resolution, accepted and resolved", async () => {
  const m = memory();
  const actions = createActions(config, { orders: m.orders, issues: m.issues, quotes: {}, settlements: {} }, { tag: {} });
  const operations = createOperations(config, { ...m, settlements: {}, sendRequest: async () => {} });

  const opened = (await actions.issue({ context, message: { issue: raise() } })).message.issue;
  assert.strictEqual(opened.status, "PROCESSING");
  assert.strictEqual(opened.expected_response_time.duration, "PT2H");
  assert.ok(opened.respondent_ids.includes(config.subscriberId));
  assert.deepStrictEqual(opened.actions.map((a) => a.descriptor.code), ["OPEN", "PROCESSING"]);

  // the same issue sent again changes nothing
  assert.strictEqual((await actions.issue({ context, message: { issue: raise() } })).message.issue.actions.length, 2);

  const asked = await operations.askForInformation("ISSUE-1", [{ shortDesc: "Please send a photo of the pass" }]);
  assert.strictEqual(asked.status, 200);
  const message = m.sent.at(-1);
  assert.strictEqual(message.action, "on_issue");
  assert.notStrictEqual(message.context.message_id, context.message_id, "a message of ours has a new message id");
  assert.strictEqual(message.context.transaction_id, context.transaction_id);
  assert.strictEqual(message.payload.message.issue.actions.at(-1).descriptor.code, "INFO_REQUESTED");

  const tooMuch = await operations.proposeResolutions("ISSUE-1", [{ code: "REFUND", refundAmount: 9999 }]);
  assert.strictEqual(tooMuch.status, 400);
  assert.strictEqual((await operations.resolveIssue("ISSUE-1")).status, 400, "nothing was accepted yet");

  const proposed = await operations.proposeResolutions("ISSUE-1", [{ code: "REFUND", refundAmount: 2350, shortDesc: "Full refund" }, { code: "NO_ACTION" }]);
  assert.strictEqual(proposed.status, 200);
  const offered = m.sent.at(-1).payload.message.issue.resolutions;
  assert.deepStrictEqual(offered.map((r) => r.id), ["R_PARENT", "R1", "R2"]);
  assert.strictEqual(offered[1].tags[0].list[0].value, "2350");

  const accepted = { id: "A9", descriptor: { code: "RESOLUTION_ACCEPTED" }, ref_id: "R1", ref_type: "RESOLUTIONS", updated_at: "2026-12-26T12:00:00.000Z", action_by: buyerApp.id };
  await actions.issue({ context: { ...context, message_id: "33333333-3333-4333-8333-333333333333" }, message: { issue: raise("ISSUE-1", { actions: [...raise().actions, accepted] }) } });

  const resolved = await operations.resolveIssue("ISSUE-1");
  assert.strictEqual(resolved.status, 200);
  assert.strictEqual(resolved.issue.status, "RESOLVED");
  assert.strictEqual(m.sent.at(-1).payload.message.issue.status, "RESOLVED");

  const closed = { id: "A10", descriptor: { code: "CLOSED" }, updated_at: "2026-12-26T13:00:00.000Z", action_by: buyerApp.id };
  const final = (await actions.issue({ context, message: { issue: raise("ISSUE-1", { actions: [...raise().actions, accepted, closed] }) } })).message.issue;
  assert.strictEqual(final.status, "CLOSED");
  assert.strictEqual((await operations.askForInformation("ISSUE-1", [{ shortDesc: "More?" }])).status, 400, "a closed issue cannot be reopened by us");
});

test("an escalation adds the grievance officer", async () => {
  const m = memory();
  const actions = createActions(config, { orders: m.orders, issues: m.issues, quotes: {}, settlements: {} }, { tag: {} });
  await actions.issue({ context, message: { issue: raise() } });
  const escalate = { id: "A2", descriptor: { code: "ESCALATED" }, updated_at: "2026-12-26T11:00:00.000Z", action_by: buyerApp.id };
  const issue = (await actions.issue({ context, message: { issue: raise("ISSUE-1", { actions: [...raise().actions, escalate] }) } })).message.issue;
  assert.strictEqual(issue.level, "GRIEVANCE");
  assert.deepStrictEqual(issue.resolver_ids, ["seller.example.com-GRO"]);
});

test("complaints that cannot be taken up are answered with IGM errors", async () => {
  const m = memory();
  const actions = createActions(config, { orders: m.orders, issues: m.issues, quotes: {}, settlements: {} }, { tag: {} });
  assert.strictEqual((await actions.issue({ context, message: { issue: { ...raise(), refs: [{ ref_id: "NOPE", ref_type: "ORDER" }] } } })).error.code, "IGM002");
  assert.strictEqual((await actions.issue({ context, message: { issue: { ...raise(), refs: [] } } })).error.code, "IGM002");
  assert.strictEqual((await actions.issue({ context, message: {} })).error.code, "IGM001");
  assert.strictEqual((await actions.issue_status({ context, message: { issue_id: "UNKNOWN" } })).error.code, "IGM005");

  await actions.issue({ context, message: { issue: raise() } });
  const other = { ...context, bap_id: "other.example.com", bap_uri: "https://other.example.com" };
  assert.strictEqual((await actions.issue_status({ context: other, message: { issue_id: "ISSUE-1" } })).error.code, "IGM005", "another buyer app cannot read it");
  assert.strictEqual((await actions.issue_status({ context, message: { issue_id: "ISSUE-1" } })).message.issue.id, "ISSUE-1");
});

test("a message that could not be sent is reported, and the change stays saved", async () => {
  const m = memory();
  const actions = createActions(config, { orders: m.orders, issues: m.issues, quotes: {}, settlements: {} }, { tag: {} });
  await actions.issue({ context, message: { issue: raise() } });
  const operations = createOperations(config, { ...m, settlements: {}, sendRequest: async () => {}, send: async () => { throw new Error("buyer app down"); } });
  const result = await operations.askForInformation("ISSUE-1", [{ shortDesc: "Photo please" }]);
  assert.deepStrictEqual([result.status, result.sent, result.sendError], [200, false, "buyer app down"]);
  assert.strictEqual(m.stored.get("ISSUE-1").status, "PROCESSING");
  assert.strictEqual(m.sent.at(-1).failure, "buyer app down");
});

test("a claimed entry ticket completes the order and the status reply says so", async () => {
  const { orderMessage } = require("../src/orders/orderMessage");
  const { authorizationFor } = require("../src/orders/entryTicket");
  const booked = { ...order, status: "ACTIVE", entryCode: "TAG-CODE", visitDate: "2026-12-30", visitTime: null, lines: [{ listingId: 1, catalogItemId: "L1-adult", title: "Fort", ticketType: "adult", quantity: 1, cancelledQuantity: 0, unitPrice: 100 }], billing: { name: "A" }, paymentReference: "P1", createdAt: "2026-12-26T10:00:00.000Z", updatedAt: "2026-12-26T10:00:00.000Z" };
  const m = memory();
  m.orders.findAnywhere = async (id) => (id === booked.orderId ? booked : null);
  m.orders.markCompleted = async () => { if (booked.status !== "ACTIVE") return false; booked.status = "COMPLETED"; return true; };
  const operations = createOperations(config, { ...m, settlements: {}, sendRequest: async () => {}, orderMessage: (o, opts) => orderMessage(o, opts) });

  const before = orderMessage(booked, { authorization: await authorizationFor(booked) }).order;
  assert.strictEqual(before.status, "ACTIVE");
  assert.strictEqual(before.fulfillments[0].state.descriptor.code, "CONFIRMED");
  assert.strictEqual(before.fulfillments[0].stops.find((s) => s.authorization).authorization.status, "UNCLAIMED");

  assert.strictEqual((await operations.claimEntry("NOPE")).status, 404);
  assert.strictEqual((await operations.claimEntry(booked.orderId)).status, 200);
  const told = m.sent.filter((s) => s.unsolicited);
  assert.deepStrictEqual([told.length, told[0].action, told[0].payload.message.order.status], [1, "status", "COMPLETED"], "the buyer app is told once");
  assert.strictEqual((await operations.claimEntry(booked.orderId)).status, 200, "claiming twice changes nothing");
  assert.strictEqual(m.sent.filter((s) => s.unsolicited).length, 1);

  const after = orderMessage(booked, { authorization: await authorizationFor(booked) }).order;
  assert.strictEqual(after.status, "COMPLETED");
  assert.strictEqual(after.fulfillments[0].state.descriptor.code, "COMPLETED");
  assert.strictEqual(after.fulfillments[0].stops.find((s) => s.authorization).authorization.status, "CLAIMED");

  booked.status = "CANCELLED";
  assert.strictEqual((await operations.claimEntry(booked.orderId)).status, 400, "a cancelled order cannot be claimed");
});

test("a complaint TAG raises: opened, information given, resolution accepted or rejected, escalated and closed", () => {
  const seller = require("../src/igm/sellerIssue");
  const cfg = { ...config, supportPhone: "9181797904" };
  const booked = { orderId: "TAG-ORDER-1", transactionId: context.transaction_id, buyerApp };
  assert.ok(seller.raise(booked, {}, cfg).error, "a complaint needs a category and a description");

  let issue = { ...seller.raise(booked, { categoryCode: "VIS001", shortDesc: "Seller not visible" }, cfg).issue };
  assert.strictEqual(issue.raisedBy, "SELLER");
  assert.deepStrictEqual(issue.actions.map((a) => a.code), ["OPEN"]);
  assert.ok(issue.actors.every((a) => a.info.org.name === "seller.example.com::ONDC:TRV14" && a.info.person.name && a.info.contact.phone));
  assert.ok(seller.provideInfo(issue, { shortDesc: "x" }).error, "nothing was asked for yet");
  assert.ok(seller.close(issue).error, "only a resolved complaint is closed");

  // what the buyer app answers is recorded once, however often it is repeated
  const answer = { status: "PROCESSING", last_action_id: "B2", actors: [{ id: "NP2", type: "COUNTERPARTY_NP", info: {} }], actions: [
    { id: "B1", descriptor: { code: "PROCESSING", short_desc: "Looking" }, updated_at: "2026-12-28T10:00:00.000Z", action_by: "NP2" },
    { id: "B2", descriptor: { code: "INFO_REQUESTED", name: "INFO001", short_desc: "Send a photo" }, updated_at: "2026-12-28T10:01:00.000Z", action_by: "NP2" }] };
  issue = seller.applyBuyerAppUpdate(issue, answer);
  issue = seller.applyBuyerAppUpdate(issue, answer);
  assert.deepStrictEqual(issue.actions.map((a) => a.id).slice(1), ["B1", "B2"]);
  assert.strictEqual(issue.actors.length, 3);

  issue = seller.provideInfo(issue, { shortDesc: "Photo attached" }).issue;
  const given = issue.actions.at(-1);
  assert.deepStrictEqual([given.code, given.refId, given.actionBy], ["INFO_PROVIDED", "B2", "NP1"]);
  assert.ok(seller.provideInfo(issue, { shortDesc: "again" }).error, "the request was already answered");

  assert.ok(seller.acceptResolution(issue).error, "no resolution proposed yet");
  issue = seller.applyBuyerAppUpdate(issue, { status: "PROCESSING", resolutions: [
    { id: "R_PARENT", descriptor: { code: "PARENT" }, proposed_by: "NP2" },
    { id: "R1", ref_id: "R_PARENT", descriptor: { code: "REFUND", short_desc: "Refund" }, proposed_by: "NP2", tags: [{ descriptor: { code: "RESOLUTION_DETAILS" }, list: [{ descriptor: { code: "REFUND_AMOUNT" }, value: "450" }] }] }] });
  assert.strictEqual(issue.resolutions.find((r) => r.id === "R1").refundAmount, 450);
  const rejected = seller.rejectResolution(issue).issue.actions.at(-1);
  assert.deepStrictEqual([rejected.code, rejected.refId, rejected.refType], ["RESOLUTION_REJECTED", "R1", "RESOLUTIONS"]);
  assert.strictEqual(seller.escalate(issue).issue.level, "GRIEVANCE");

  issue = seller.acceptResolution(issue, "R1").issue;
  assert.strictEqual(issue.actions.at(-1).code, "RESOLUTION_ACCEPTED");
  issue = seller.applyBuyerAppUpdate(issue, { status: "RESOLVED" });
  issue = seller.close(issue).issue;
  assert.deepStrictEqual([issue.status, issue.actions.at(-1).code], ["CLOSED", "CLOSED"]);
  assert.ok(seller.escalate(issue).error, "a closed complaint cannot change");
});

test("TAG cancelling a whole order refunds it in full, releases the tickets and tells the buyer app", async () => {
  const booked = { orderId: "TAG-ORDER-9", status: "ACTIVE", paidAmount: 2350, buyerApp, transactionId: context.transaction_id, entryCode: "C", visitDate: "2026-12-30", cancellations: [],
    lines: [{ catalogItemId: "L1-adult", listingId: 1, title: "Fort", ticketType: "adult", quantity: 2, cancelledQuantity: 0, unitPrice: 1000 }, { catalogItemId: "L1-child", listingId: 1, title: "Fort", ticketType: "child", quantity: 1, cancelledQuantity: 0, unitPrice: 300 }],
    billing: { name: "A" }, paymentReference: "P", createdAt: "2026-12-26T10:00:00.000Z", updatedAt: "2026-12-26T10:00:00.000Z" };
  const { orderMessage } = require("../src/orders/orderMessage");
  const m = memory(), released = [];
  m.orders.findAnywhere = async (id) => (id === booked.orderId ? booked : null);
  m.orders.changeOrder = async (c, id, reason, decide) => {
    const plan = (await decide(booked))?.cancellation;
    if (plan) { booked.status = "CANCELLED"; booked.cancellations.push({ reasonId: reason, cancelledBy: plan.cancelledBy, refundAmount: plan.refundAmount, feeAmount: plan.feeAmount }); booked.lines.forEach((l) => { l.cancelledQuantity = l.quantity; }); }
    return { order: booked };
  };
  const tag = { reduce: async (id, left) => { released.push([id, left]); return { ok: true }; } };
  const operations = createOperations(config, { ...m, settlements: {}, sendRequest: async () => {}, tag, orderMessage: (o, opts) => orderMessage(o, opts) });
  assert.strictEqual((await operations.cancelOrder("NOPE", "011")).status, 404);
  assert.strictEqual((await operations.cancelOrder(booked.orderId)).status, 400, "the reason is required");
  const done = await operations.cancelOrder(booked.orderId, "011");
  assert.strictEqual(done.status, 200);
  assert.strictEqual(Number(done.refundAmount), 2350, "all of what was paid");
  assert.deepStrictEqual(released, [[booked.orderId, 0]]);
  const told = m.sent.find((s) => s.unsolicited);
  assert.strictEqual(told.action, "cancel");
  const order = told.payload.message.order;
  assert.deepStrictEqual([order.status, order.cancellation.cancelled_by, order.cancellation.reason.descriptor.code], ["CANCELLED", "PROVIDER", "011"]);
  assert.strictEqual((await operations.cancelOrder(booked.orderId, "011")).status, 400, "a cancelled order cannot be cancelled again");
});

test("a buyer app that registered for incremental pulls is sent the catalogue as it is now, one page of it", async () => {
  const m = memory();
  const tags = (register) => [{ descriptor: { code: "INCREMENTAL_PULL" }, list: [{ descriptor: { code: "REGISTER" }, value: register }] }];
  const stored = { context: { ...context, domain: "ONDC:TRV14", version: "2.0.0", location: { city: { code: "std:080" } } }, message: { intent: { tags: tags("true") } } };
  m.messages.findIncoming = async (id) => (id === context.transaction_id ? stored : null);
  const search = async () => [{ message: { page: 0 } }, { message: { page: 1 } }, { message: { page: 2 } }];
  const operations = createOperations(config, { ...m, settlements: {}, sendRequest: async () => {}, search });

  assert.strictEqual((await operations.pushCatalog("NOPE")).status, 404);
  assert.strictEqual((await operations.pushCatalog(context.transaction_id, 3)).status, 400);
  assert.strictEqual((await operations.pushCatalog(context.transaction_id)).sent, true);
  assert.strictEqual((await operations.pushCatalog(context.transaction_id, 1)).sent, true);
  const told = m.sent.filter((s) => s.unsolicited);
  assert.deepStrictEqual(told.map((s) => [s.action, s.payload.message.page]), [["search", 2], ["search", 1]]);
  assert.notStrictEqual(told[0].context.message_id, context.message_id);

  stored.message.intent.tags = tags("false");
  assert.strictEqual((await operations.pushCatalog(context.transaction_id)).status, 400, "no registration, no push");
});
