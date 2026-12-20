const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { createApp } = require("../src/app");
const { authorizationHeader, answerChallenge } = require("../src/ondc/crypto");
const { callbackUrl } = require("../src/ondc/protocol");

const keys = () => {
  const jwk = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  return { signingPrivateKey: Buffer.from(jwk.d, "base64url").toString("base64"), signingPublicKey: Buffer.from(jwk.x, "base64url").toString("base64") };
};
const seller = { ...keys(), subscriberId: "seller.example.com", uniqueKeyId: "s1", subscriberUrl: "https://seller.example.com", domain: "ONDC:TRV14", requestId: "req-1" };
const buyer = { ...keys(), subscriberId: "buyer.example.com", uniqueKeyId: "b1" };
const context = { action: "search", domain: "ONDC:TRV14", version: "2.0.0", bap_id: buyer.subscriberId, bap_uri: "https://buyer.example.com/ondc", transaction_id: "t1", message_id: "m1" };

async function call(t, path, body, { actions, signer = buyer, tamper } = {}) {
  const sent = [];
  const lookup = async (id) => (id === buyer.subscriberId ? buyer.signingPublicKey : null);
  const app = createApp(seller, { ...(actions ? { actions } : {}), lookup, send: async (...args) => sent.push(args) });
  const server = app.listen(0);
  t.after(() => server.close());
  const text = JSON.stringify(body);
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(signer ? { Authorization: authorizationHeader(text, signer) } : {}) },
    body: tamper ? text.replace("t1", "t2") : text,
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { status: response.status, body: await response.json(), sent };
}

test("unsigned, altered or unknown requests are refused", async (t) => {
  for (const options of [{ signer: null }, { tamper: true }, { signer: { ...buyer, subscriberId: "stranger.example.com" } }]) {
    assert.strictEqual((await call(t, "/search", { context }, options)).status, 401);
  }
});

test("an action that is not built answers NACK", async (t) => {
  const r = await call(t, "/select", { context: { ...context, action: "select" } });
  assert.strictEqual(r.body.message.ack.status, "NACK");
});

test("a built action is acknowledged and then replied to", async (t) => {
  const r = await call(t, "/search", { context }, { actions: { search: async () => ({ message: { catalog: {} } }) } });
  assert.strictEqual(r.body.message.ack.status, "ACK");
  assert.strictEqual(r.sent.length, 1);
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
