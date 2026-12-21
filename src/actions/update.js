/** Partial cancellation: each named item states how many of its tickets are to remain. */
const { cancellationReply } = require("./cancellationReply");

const createUpdate = ({ orders }, tag, messages) => async ({ context, message }) => {
  // the specification's update carries no order id: the transaction identifies the order
  const orderId = message?.order?.id || (await orders.findByTransaction(context))?.orderId || "";
  const reason = message?.order?.cancellation?.reason;
  return cancellationReply(orders, tag, messages, context, {
    orderId,
    type: reason?.descriptor?.code,
    reasonId: reason?.id,
    keepFor: () => new Map((message?.order?.items || []).map((i) => [i.id, i.quantity?.selected?.count])),
  });
};

module.exports = { createUpdate };
