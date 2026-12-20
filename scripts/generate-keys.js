// Prints a new key set for this seller app. Copy the lines into .env; keep them out of Git and chat.
const crypto = require("crypto");

const signing = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
const seed = Buffer.from(signing.d, "base64url"), pub = Buffer.from(signing.x, "base64url");
const encryption = crypto.generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "der" }, privateKeyEncoding: { type: "pkcs8", format: "der" } });

console.log(`SIGNING_PRIVATE_KEY=${Buffer.concat([seed, pub]).toString("base64")}`);
console.log(`SIGNING_PUBLIC_KEY=${pub.toString("base64")}`);
console.log(`ENCRYPTION_PRIVATE_KEY=${encryption.privateKey.toString("base64")}`);
console.log(`ENCRYPTION_PUBLIC_KEY=${encryption.publicKey.toString("base64")}`);
