const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { createApp } = require("../src/http/app");
const { authorizationHeader, answerChallenge } = require("../src/ondc/crypto");
const { callbackUrl } = require("../src/ondc/protocol");

const keys = () => {
  const jwk = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  return { signingPrivateKey: Buffer.from(jwk.d, "base64url").toString("base64"), signingPublicKey: Buffer.from(jwk.x, "base64url").toString("base64") };
};
const seller = { ...keys(), subscriberId: "seller.example.com", uniqueKeyId: "s1", subscriberUrl: "https://seller.example.com", domain: "ONDC:TRV14", requestId: "req-1" };
const buyer = { ...keys(), subscriberId: "buyer.example.com", uniqueKeyId: "b1" };
const context = { action: "search", domain: "ONDC:TRV14", version: "2.0.0", bap_id: buyer.subscriberId, bap_uri: "https://buyer.example.com/ondc", transaction_id: crypto.randomUUID(), message_id: crypto.randomUUID() };

const memoryMessages = () => {
  const incoming = new Set(), outgoing = [];
  return {
    outgoing,
    async recordIncoming(c) { const key = `${c.transaction_id}|${c.message_id}|${c.action}`; return incoming.has(key) ? false : Boolean(incoming.add(key)); },
    async recordOutgoing(c, action, payload, failure) { outgoing.push({ action, failure }); },
  };
};

async function start(t, actions) {
  const sent = [], messages = memoryMessages();
  const lookup = async (id) => (id === buyer.subscriberId ? buyer.signingPublicKey : null);
  const server = createApp(seller, { actions, messages, lookup, send: async (...args) => sent.push(args) }).listen(0);
  t.after(() => server.close());
  const call = async (path, body, { signer = buyer, tamper } = {}) => {
    const text = JSON.stringify(body);
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(signer ? { Authorization: authorizationHeader(text, signer) } : {}) },
      body: tamper ? text.replace("buyer.example.com/ondc", "buyer.example.com/ondx") : text,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { status: response.status, body: await response.json() };
  };
  return { call, sent, messages };
}

test("unsigned, altered or unknown requests are refused", async (t) => {
  const { call } = await start(t, { search: async () => null });
  for (const options of [{ signer: null }, { tamper: true }, { signer: { ...buyer, subscriberId: "stranger.example.com" } }]) {
    assert.strictEqual((await call("/search", { context }, options)).status, 401);
  }
});

test("an action that is not built answers NACK", async (t) => {
  const { call } = await start(t, { init: null });
  assert.strictEqual((await call("/init", { context: { ...context, action: "init" } })).body.message.ack.status, "NACK");
});

test("a request is acknowledged, replied to once, and a repeat is not processed again", async (t) => {
  const { call, sent, messages } = await start(t, { search: async () => ({ message: { catalog: {} } }) });
  for (let i = 0; i < 2; i++) assert.strictEqual((await call("/search", { context })).body.message.ack.status, "ACK");
  assert.strictEqual(sent.length, 1);
  assert.deepStrictEqual(messages.outgoing, [{ action: "search", failure: undefined }]);
});

test("a doubled slash in front of the action is accepted", async (t) => {
  const { call } = await start(t, { search: async () => null });
  assert.strictEqual((await call("//search", { context })).body.message.ack.status, "ACK");
});

test("the address given to buyer apps has no trailing slash", () => {
  assert.strictEqual(require("../src/config").load({ SUBSCRIBER_URL: "https://seller.example.com/" }).subscriberUrl, "https://seller.example.com");
});

test("replies go only to the buyer app's own HTTPS address", () => {
  assert.strictEqual(callbackUrl(context, "search"), "https://buyer.example.com/ondc/on_search");
  for (const bap_uri of ["http://buyer.example.com", "https://127.0.0.1", "https://buyer.example.com.evil.test"]) {
    assert.throws(() => callbackUrl({ ...context, bap_uri }, "search"));
  }
});

test("the registry's subscription challenge is answered", () => {
  const pair = () => crypto.generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "der" }, privateKeyEncoding: { type: "pkcs8", format: "der" } });
  const ours = pair(), registry = pair();
  const shared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey({ key: registry.privateKey, format: "der", type: "pkcs8" }),
    publicKey: crypto.createPublicKey({ key: ours.publicKey, format: "der", type: "spki" }),
  });
  const cipher = crypto.createCipheriv("aes-256-ecb", shared, null);
  const challenge = Buffer.concat([cipher.update("hello"), cipher.final()]).toString("base64");
  assert.strictEqual(answerChallenge(challenge, ours.privateKey.toString("base64"), registry.publicKey.toString("base64")), "hello");
});
