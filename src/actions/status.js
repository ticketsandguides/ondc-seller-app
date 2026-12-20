const { orderMessage } = require("../orders/orderMessage");
const { authorizationFor } = require("../orders/entryTicket");
const { refuse } = require("../orders/errors");

const unknownOrder = (orderId) => ({ message: { order: { id: String(orderId || ""), provider: { id: "TAG" } } }, error: refuse("unknownOrder").error });

/** by order_id, or (after a confirm that got no answer) by the transaction */
const createStatus = ({ orders }) => async ({ context, message }) => {
  const order = message?.order_id ? await orders.findById(context, message.order_id) : await orders.findByTransaction(context);
  if (!order) return unknownOrder(message?.order_id);
  return { message: orderMessage(order, { authorization: await authorizationFor(order) }) };
};

module.exports = { createStatus, unknownOrder };
