/** ONDC message signing (Ed25519 over a BLAKE-512 digest) and the registry's subscription challenge (X25519 + AES-256). */
const crypto = require("crypto");

const b64url = (buffer) => buffer.toString("base64url");
const digestOf = (body) => crypto.createHash("blake2b512").update(body).digest("base64");
const signingString = (created, expires, body) => `(created): ${created}\n(expires): ${expires}\ndigest: BLAKE-512=${digestOf(body)}`;

// ONDC exchanges raw keys in base64: the private signing key is the 32-byte seed, often followed by the 32-byte public key
const privateKey = (secret, publicKey) => crypto.createPrivateKey({
  format: "jwk",
  key: { kty: "OKP", crv: "Ed25519", d: b64url(Buffer.from(secret, "base64").subarray(0, 32)), x: b64url(Buffer.from(publicKey, "base64")) },
});
const publicKeyFrom = (publicKey) => crypto.createPublicKey({ format: "jwk", key: { kty: "OKP", crv: "Ed25519", x: b64url(Buffer.from(publicKey, "base64")) } });

function authorizationHeader(body, config, now = Math.floor(Date.now() / 1000)) {
  const expires = now + 300;
  const signature = crypto.sign(null, Buffer.from(signingString(now, expires, body)), privateKey(config.signingPrivateKey, config.signingPublicKey)).toString("base64");
  return `Signature keyId="${config.subscriberId}|${config.uniqueKeyId}|ed25519",algorithm="ed25519",created="${now}",expires="${expires}",headers="(created) (expires) digest",signature="${signature}"`;
}

function parseHeader(header) {
  if (typeof header !== "string" || !header.startsWith("Signature ")) return null;
  const fields = Object.fromEntries([...header.slice(10).matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const [subscriberId, uniqueKeyId, algorithm] = String(fields.keyId || "").split("|");
  const created = Number(fields.created), expires = Number(fields.expires);
  if (!subscriberId || !uniqueKeyId || algorithm !== "ed25519" || !fields.signature || !Number.isFinite(created) || !Number.isFinite(expires)) return null;
  return { subscriberId, uniqueKeyId, created, expires, signature: fields.signature };
}

/** body must be the exact bytes received */
function verifySignature(parsed, body, publicKey, now = Math.floor(Date.now() / 1000)) {
  if (parsed.created > now + 30 || parsed.expires < now) return false;
  return crypto.verify(null, Buffer.from(signingString(parsed.created, parsed.expires, body)), publicKeyFrom(publicKey), Buffer.from(parsed.signature, "base64"));
}

/** the answer to /on_subscribe: the challenge is encrypted with the key shared between us and the registry */
function answerChallenge(challenge, encryptionPrivateKey, ondcPublicKey) {
  const shared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey({ key: Buffer.from(encryptionPrivateKey, "base64"), format: "der", type: "pkcs8" }),
    publicKey: crypto.createPublicKey({ key: Buffer.from(ondcPublicKey, "base64"), format: "der", type: "spki" }),
  });
  const decipher = crypto.createDecipheriv("aes-256-ecb", shared, null);
  return Buffer.concat([decipher.update(Buffer.from(challenge, "base64")), decipher.final()]).toString("utf8");
}

/** the file the registry reads at /ondc-site-verification.html: the request id, signed without hashing */
const signRequestId = (config) => crypto.sign(null, Buffer.from(config.requestId), privateKey(config.signingPrivateKey, config.signingPublicKey)).toString("base64");

module.exports = { authorizationHeader, parseHeader, verifySignature, answerChallenge, signRequestId, digestOf };
