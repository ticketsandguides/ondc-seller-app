/** The entry ticket of an order: TAG's own ticket code, which the gate scans, sent to the buyer app as a QR image. */
const crypto = require("crypto");
const QRCode = require("qrcode");
const { startOfDay, endOfDay } = require("./visitTime");

/** the same buyer transaction always gets the same order id, so a confirm that is retried cannot book twice */
const orderIdFor = (context) => `TAG-${crypto.createHash("sha256").update(`${context.bap_id}|${context.transaction_id}`).digest("hex").slice(0, 16).toUpperCase()}`;

async function authorizationFor(order) {
  const image = await QRCode.toBuffer(order.entryCode, { type: "png", margin: 2, width: 256 });
  return {
    type: "QR",
    token: image.toString("base64"),
    // ONDC allows only CLAIMED and UNCLAIMED: a cancelled order's pass is never claimed, its order status says it is void
    status: order.status === "COMPLETED" ? "CLAIMED" : "UNCLAIMED",
    ...(order.visitDate ? { valid_from: startOfDay(order.visitDate), valid_to: endOfDay(order.visitDate) } : {}),
  };
}

module.exports = { orderIdFor, authorizationFor };
