/** Shared by cancel (every ticket) and update (some tickets). SOFT_CANCEL only quotes the charge; CONFIRM_CANCEL carries it out. */
const { planCancellation } = require("../orders/cancellation");
const { orderMessage } = require("../orders/orderMessage");
const { authorizationFor } = require("../orders/entryTicket");
const { refuse } = require("../orders/errors");
const { unknownOrder } = require("./status");

async function cancellationReply(orders, context, { orderId, type, reasonId, keepFor }) {
  if (type !== "SOFT_CANCEL" && type !== "CONFIRM_CANCEL") {
    return { message: { order: { id: String(orderId || ""), provider: { id: "TAG" } } }, error: refuse("cancellationNotAllowed").error };
  }
  let plan;
  const { order } = await orders.changeOrder(context, orderId, reasonId, (current) => {
    plan = planCancellation(current, keepFor(current));
    return type === "CONFIRM_CANCEL" ? plan : null;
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
