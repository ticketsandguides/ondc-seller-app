/** The entry ticket of an order: TAG's own ticket code, which the gate scans, sent to the buyer app as a QR image. */
const crypto = require("crypto");
const QRCode = require("qrcode");

/** the same buyer transaction always gets the same order id, so a confirm that is retried cannot book twice */
const orderIdFor = (context) => `TAG-${crypto.createHash("sha256").update(`${context.bap_id}|${context.transaction_id}`).digest("hex").slice(0, 16).toUpperCase()}`;

async function authorizationFor(order) {
  const image = await QRCode.toBuffer(order.entryCode, { type: "png", margin: 2, width: 256 });
  return {
    type: "QR",
    token: image.toString("base64"),
    status: order.status === "CANCELLED" ? "VOID" : "UNCLAIMED",
    ...(order.visitDate ? { valid_to: `${order.visitDate}T23:59:59+05:30` } : {}),
  };
}

module.exports = { orderIdFor, authorizationFor };
