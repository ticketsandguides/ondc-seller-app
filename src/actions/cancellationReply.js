/** Shared by cancel (every ticket) and update (some tickets). SOFT_CANCEL only quotes the charge; CONFIRM_CANCEL carries it out. */
const { planCancellation } = require("../orders/cancellation");
const { orderMessage } = require("../orders/orderMessage");
const { authorizationFor } = require("../orders/entryTicket");
const { refuse } = require("../orders/errors");
const { unknownOrder } = require("./status");

async function cancellationReply(orders, tag, context, { orderId, type, reasonId, keepFor }) {
  if (type !== "SOFT_CANCEL" && type !== "CONFIRM_CANCEL") {
    return { message: { order: { id: String(orderId || ""), provider: { id: "TAG" } } }, error: refuse("cancellationNotAllowed").error };
  }
  let plan;
  // TAG is told while the order is locked: the order changes only if TAG's booking did, and telling it again is harmless
  const { order } = await orders.changeOrder(context, orderId, reasonId, async (current) => {
    plan = planCancellation(current, keepFor(current));
    if (type !== "CONFIRM_CANCEL" || plan.error) return null;
    const changed = await tag.reduce(current.orderId, plan.cancellation.ticketsLeft);
    if (!changed.ok) plan = refuse("cancellationNotAllowed");
    return changed.ok ? plan : null;
  });
  if (!order) return unknownOrder(orderId);
  const authorization = await authorizationFor(order);
  if (plan.error) return { message: orderMessage(order, { authorization }), error: plan.error };
  if (type === "CONFIRM_CANCEL") return { message: orderMessage(order, { authorization }) };

  // what the order would look like, without changing it
  const lines = order.lines.map((line) => ({
    ...line,
    cancelledQuantity: line.cancelledQuantity + (plan.cancellation.lines.find((l) => l.catalogItemId === line.catalogItemId)?.quantity || 0),
  }));
  return {
    message: orderMessage(order, { status: "SOFT_CANCEL", lines, cancellations: [...order.cancellations, { feeAmount: plan.cancellation.feeAmount }], authorization }),
  };
}

module.exports = { cancellationReply };
