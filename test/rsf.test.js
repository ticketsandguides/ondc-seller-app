// RSF reconciliation: the buyer app that collected the money and TAG compare what an order settles to.
const test = require("node:test");
const assert = require("node:assert");
const { createActions } = require("../src/actions");
const { createOperations } = require("../src/operations/service");
const { answerOrder, booksOf, finderFee, orderForRecon } = require("../src/rsf/reconciliation");

const config = { subscriberId: "seller.example.com", subscriberUrl: "https://seller.example.com", domain: "ONDC:TRV14", country: "IND" };
const buyerApp = { id: "buyer.example.com", uri: "https://buyer.example.com/ondc", city: "std:080" };
const terms = [{ descriptor: { code: "BAP_TERMS" }, list: [{ descriptor: { code: "BUYER_FINDER_FEES_PERCENTAGE" }, value: "3" }, { descriptor: { code: "BUYER_FINDER_FEES_TYPE" }, value: "percent" }] }];
const order = { orderId: "TAG-ORDER-1", status: "ACTIVE", paidAmount: 1000, cancellations: [], buyerAppTerms: terms, buyerApp };
const rupees = (value) => ({ currency: "INR", value });
const theirs = (extra = {}) => ({
  id: "TAG-ORDER-1", status: "COMPLETED",
  settlements: [{ id: "S1", payment_id: "P1", receiver_status: "PENDING", amount: rupees("970.00"), commission: rupees("30.00"), withholding_amount: rupees("0.00"), tcs: rupees("1.00"), tds: rupees("2.00"), ...extra }],
});

test("TAG's books: what was paid, less refunds, less the buyer app's finder fee", () => {
  assert.deepStrictEqual(finderFee(terms), { percent: 3 });
  assert.deepStrictEqual(finderFee(undefined), { percent: 0 });
  const books = booksOf({ ...order, cancellations: [{ refundAmount: 200 }] });
  assert.deepStrictEqual([books.net, books.commission, books.receivable], [80000, 2400, 77600]);
  assert.strictEqual(booksOf({ ...order, cancellations: [{ refundAmount: 1000 }] }).commission, 0);
});

test("figures that agree are in accord and get a due date; TDS and TCS are passed back, not compared", () => {
  const { order: answer, accord } = answerOrder(order, theirs(), new Map(), new Date("2026-12-26T10:00:00Z"));
  assert.strictEqual(accord, true);
  assert.strictEqual(answer.recon_accord, true);
  assert.strictEqual(answer.settlements[0].due_date, "2026-12-27");
  assert.strictEqual(answer.settlements[0].amount.diff_value, "0.00");
  assert.strictEqual(answer.settlements[0].tds.value, "2.00");
});

test("a difference is reported as our value minus theirs, and is not in accord", () => {
  const { order: answer, accord, differences } = answerOrder(order, theirs({ amount: rupees("950.00") }), new Map());
  assert.strictEqual(accord, false);
  assert.strictEqual(answer.settlements[0].amount.value, "970.00");
  assert.strictEqual(answer.settlements[0].amount.diff_value, "20.00");
  assert.strictEqual(differences.amount, "20.00");
  assert.ok(answer.settlements[0].remarks.short_desc);
  assert.strictEqual(answer.settlements[0].due_date, undefined);
});

test("SETTLED is agreed only when TAG has recorded the money", () => {
  const settled = theirs({ receiver_status: "SETTLED" });
  assert.strictEqual(answerOrder(order, settled, new Map()).accord, false);
  const receipts = new Map([["S1", { status: "SETTLED", amount: 970, refNo: "UTR1" }]]);
  const agreed = answerOrder(order, settled, receipts);
  assert.strictEqual(agreed.accord, true);
  assert.strictEqual(agreed.order.settlements[0].due_date, undefined, "already settled: nothing is due");
});

test("the collector's SETTLED is read from collector_status and echoed back as theirs", () => {
  const settled = theirs({ receiver_status: undefined, collector_status: "SETTLED" });
  const answer = answerOrder(order, settled, new Map());
  assert.strictEqual(answer.order.settlements[0].collector_status, "SETTLED");
  assert.strictEqual(answer.order.settlements[0].receiver_status, "PENDING", "TAG has not recorded the money yet");
  assert.strictEqual(answer.accord, false);
  const receipts = new Map([["S1", { status: "SETTLED", amount: 970, refNo: "UTR1" }]]);
  assert.strictEqual(answerOrder(order, settled, receipts).accord, true);
});

function memory() {
  const receipts = new Map(), recons = [], sent = [];
  const orders = {
    async findById(c, id) { return c.bap_id === buyerApp.id && id === order.orderId ? order : null; },
    async findAnywhere(id) { return id === order.orderId ? order : null; },
  };
  const settlements = {
    async receiptsById(ids) { return new Map(ids.filter((id) => receipts.has(id)).map((id) => [id, receipts.get(id)])); },
    async receiptsForOrder() { return [...receipts].map(([settlementId, r]) => ({ settlementId, ...r })); },
    async saveReceipt({ settlementId, status, amount, refNo }) { receipts.set(settlementId, { status, amount, refNo }); },
    async saveReconciliation(r) { recons.push(r); },
  };
  return { orders, settlements, receipts, recons, sent };
}
const context = { transaction_id: "11111111-1111-4111-8111-111111111111", message_id: "22222222-2222-4222-8222-222222222222", bap_id: buyerApp.id, bap_uri: buyerApp.uri };

test("recon is answered per order and the outcome kept; an unknown order is error 70030", async () => {
  const m = memory();
  const actions = createActions(config, { orders: m.orders, settlements: m.settlements, issues: {}, quotes: {} }, { tag: {} });
  const reply = await actions.recon({ context, message: { orders: [theirs()] } });
  assert.strictEqual(reply.message.orders[0].recon_accord, true);
  assert.deepStrictEqual(m.recons.map((r) => [r.orderId, r.startedBy, r.accord]), [["TAG-ORDER-1", "COLLECTOR", true]]);
  assert.strictEqual((await actions.recon({ context, message: { orders: [{ ...theirs(), id: "NOPE" }] } })).error.code, "70030");
  assert.strictEqual((await actions.recon({ context: { ...context, bap_id: "other.example.com" }, message: { orders: [theirs()] } })).error.code, "70030", "another buyer app's order");
  assert.strictEqual((await actions.recon({ context, message: {} })).error.code, "70002");
});

test("TAG starts a recon from what it holds and records the buyer app's on_recon", async () => {
  const m = memory();
  const requests = [], logged = [];
  const messages = { async startTransaction() {}, async recordOutgoing(c, action, payload, failure) { logged.push({ action, failure }); } };
  const operations = createOperations(config, { orders: m.orders, issues: {}, settlements: m.settlements, messages, send: async () => {}, sendRequest: async (cfg, c, action, payload) => { requests.push({ c, action, payload }); return payload; } });

  assert.strictEqual((await operations.recordReceipt({ settlementId: "S1", orderId: "TAG-ORDER-1", status: "NOPE" })).status, 400);
  assert.strictEqual((await operations.recordReceipt({ settlementId: "S1", orderId: "MISSING", status: "SETTLED" })).status, 404);
  assert.strictEqual((await operations.recordReceipt({ settlementId: "S1", orderId: "TAG-ORDER-1", status: "SETTLED", amount: 970, refNo: "UTR1" })).status, 200);

  const started = await operations.startRecon("TAG-ORDER-1");
  assert.strictEqual(started.status, 200);
  const [{ c, action, payload }] = requests;
  assert.strictEqual(action, "recon");
  assert.deepStrictEqual([c.domain, c.version, c.bap_id], ["ONDC:NTS10", "2.1.0", buyerApp.id]);
  const sentOrder = payload.message.orders[0];
  assert.strictEqual(sentOrder.amount.value, sentOrder.quote.price.value, "the price is sent as amount and as quote");
  assert.deepStrictEqual([sentOrder.id, sentOrder.settlements[0].receiver_status, sentOrder.settlements[0].amount.value, sentOrder.settlements[0].commission.value], ["TAG-ORDER-1", "SETTLED", "970.00", "30.00"]);
  assert.deepStrictEqual(logged, [{ action: "recon", failure: undefined }]);

  const actions = createActions(config, { orders: m.orders, settlements: m.settlements, issues: {}, quotes: {} }, { tag: {} });
  const answered = { id: "TAG-ORDER-1", recon_accord: false, settlements: [{ id: "S1", amount: { currency: "INR", value: "950.00", diff_value: "20.00" }, due_date: "2026-12-28" }] };
  assert.strictEqual(await actions.on_recon({ context: { ...c }, message: { orders: [answered] } }), null);
  assert.deepStrictEqual(m.recons.map((r) => [r.startedBy, r.accord, r.dueDate, r.differences["S1.amount"]]), [["RECEIVER", false, "2026-12-28", "20.00"]]);
  assert.ok(orderForRecon(order, []).settlements[0].id.startsWith("S-"), "an order with no receipt yet is sent as pending");
});
