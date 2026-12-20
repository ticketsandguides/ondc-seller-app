/** The entry ticket of an order: a random code, sent to the buyer app as a QR image. */
const crypto = require("crypto");
const QRCode = require("qrcode");

const newOrderId = () => `TAG-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
const newEntryCode = () => `TAGE-${crypto.randomBytes(18).toString("base64url")}`;

async function authorizationFor(order) {
  const image = await QRCode.toBuffer(order.entryCode, { type: "png", margin: 2, width: 256 });
  return {
    type: "QR",
    token: image.toString("base64"),
    status: order.status === "CANCELLED" ? "VOID" : "UNCLAIMED",
    ...(order.visitDate ? { valid_to: `${order.visitDate}T23:59:59+05:30` } : {}),
  };
}

module.exports = { newOrderId, newEntryCode, authorizationFor };
