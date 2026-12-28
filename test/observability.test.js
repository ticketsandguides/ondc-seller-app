const test = require("node:test");
const assert = require("node:assert");
const { scrub } = require("../src/observability/scrub");
const { createObserver } = require("../src/observability/observer");

const order = {
  context: { action: "confirm", city: "std:080", transaction_id: "t1" },
  message: { order: {
    billing: { name: "Asha Rao", phone: "9999999999", email: "a@b.com", address: { door: "12", building: "Rose Villa", street: "MG Road", locality: "Indiranagar", city: "Bengaluru", area_code: "560038", state: "Karnataka" } },
    fulfillments: [{ customer: { person: { name: "Asha Rao" }, contact: { phone: "9999999999", email: "a@b.com" } }, stops: [{ location: { descriptor: { name: "Fort" }, gps: "12.9,77.6" } }] }],
    provider: { descriptor: { name: "Heritage Walks" } },
  } },
};

test("personal details are masked, city and pincode stay", () => {
  const out = scrub(order), o = out.message.order;
  assert.strictEqual(o.billing.name, "XXXX");
  assert.strictEqual(o.billing.phone, "XXXX");
  assert.strictEqual(o.billing.email, "XXXX");
  assert.deepStrictEqual(o.billing.address, { door: "XXXX", building: "XXXX", street: "XXXX", locality: "XXXX", city: "Bengaluru", area_code: "560038", state: "Karnataka" });
  assert.strictEqual(o.fulfillments[0].customer.person.name, "XXXX");
  assert.strictEqual(o.fulfillments[0].customer.contact.phone, "XXXX");
  assert.strictEqual(o.provider.descriptor.name, "Heritage Walks");
  assert.strictEqual(o.fulfillments[0].stops[0].location.gps, "12.9,77.6");
  assert.strictEqual(order.message.order.billing.name, "Asha Rao", "the original is untouched");
});

const config = (extra) => ({ observabilityEnabled: true, observabilityToken: "tok", observabilityUrl: "https://analytics.example/push", ...extra });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("a call and its ACK are pushed with the bearer token", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => { calls.push({ url, options, body: JSON.parse(options.body) }); return { ok: true, status: 200 }; };
  createObserver(config(), { fetchImpl }).record("confirm", order, { message: { ack: { status: "ACK" } } });
  await wait(30);
  assert.deepStrictEqual(calls.map((c) => c.body.type), ["confirm", "confirm_response"]);
  assert.strictEqual(calls[0].options.headers.Authorization, "Bearer tok");
  assert.strictEqual(calls[0].body.data.message.order.billing.name, "XXXX");
  assert.strictEqual(calls[1].body.data.message.ack.status, "ACK");
});

test("a failed push is retried, and an unreachable endpoint never throws", async () => {
  let attempts = 0;
  const fetchImpl = async () => { attempts++; return attempts < 3 ? { ok: false, status: 500 } : { ok: true, status: 200 }; };
  createObserver(config(), { fetchImpl, delays: [5, 5, 5] }).record("select", order, null);
  await wait(80);
  assert.strictEqual(attempts, 3);
  const down = createObserver(config(), { fetchImpl: async () => { throw new Error("offline"); }, delays: [1], log: { error() {} } });
  down.record("select", order, null);
  await wait(40);
  assert.strictEqual(down.stats().dropped, 1);
});

test("a counterparty error with no body is shared as a TECH-ERROR", async () => {
  const bodies = [];
  const o = createObserver(config(), { fetchImpl: async (u, options) => { bodies.push(JSON.parse(options.body)); return { ok: true }; } });
  o.record("on_confirm", order, { status: 503 });
  await wait(30);
  assert.deepStrictEqual(bodies.map((b) => b.type), ["on_confirm", "TECH-ERROR"]);
  assert.strictEqual(bodies[1].data.error.code, "503");
});

test("nothing is sent unless switched on with a token", async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return { ok: true }; };
  for (const extra of [{ observabilityEnabled: false }, { observabilityToken: "" }]) createObserver(config(extra), { fetchImpl }).record("select", order, null);
  await wait(20);
  assert.strictEqual(called, false);
});
