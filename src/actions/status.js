const { authorizationFor } = require("../orders/entryTicket");
const { refuse } = require("../orders/errors");
const { istDay } = require("../orders/visitTime");

const unknownOrder = (orderId) => ({ message: { order: { id: String(orderId || ""), provider: { id: "TAG" } } }, error: refuse("unknownOrder").error });

/** by order_id, or (after a confirm that got no answer) by the transaction */
const createStatus = (config, { orders }, { orderMessage }) => async ({ context, message }) => {
  let order = message?.order_id ? await orders.findById(context, message.order_id) : await orders.findByTransaction(context);
  if (!order) return unknownOrder(message?.order_id);
  // a certification buyer app (ONDC Workbench) never visits: once the day booked has come, its status call finds the visit made
  if (config.certificationBuyerApps?.includes(context.bap_id) && order.status === "ACTIVE" && order.visitDate && order.visitDate <= istDay(new Date()) && (await orders.markCompleted(order.orderId))) order = { ...order, status: "COMPLETED" };
  return { message: orderMessage(order, { authorization: await authorizationFor(order) }) };
};

module.exports = { createStatus, unknownOrder };
