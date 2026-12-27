/** RSF /recon: the buyer app that collected the money states what each order settles to; we answer with on_recon, with our figures and the differences. */
const { answerOrder, outcomeOf } = require("../rsf/reconciliation");

const createRecon = (config, { orders, settlements }) => async ({ context, message }) => {
  const incoming = Array.isArray(message?.orders) ? message.orders : [];
  if (!incoming.length) return { error: { type: "DOMAIN-ERROR", code: "70002", message: "message.orders is required" } };
  const answered = [];
  for (const entry of incoming) {
    const order = await orders.findById(context, entry?.id);
    if (!order) return { error: { type: "DOMAIN-ERROR", code: "70030", message: `Invalid Order id ${String(entry?.id || "").slice(0, 100)}` } };
    const receipts = await settlements.receiptsById((entry.settlements || []).map((s) => s.id));
    const result = answerOrder(order, entry, receipts);
    await settlements.saveReconciliation({ transactionId: context.transaction_id, messageId: context.message_id, orderId: order.orderId, startedBy: "COLLECTOR",
      accord: result.accord, dueDate: result.order.settlements.map((s) => s.due_date).filter(Boolean).sort()[0], differences: result.differences });
    answered.push(result.order);
  }
  return { message: { orders: answered } };
};

/** on_recon: the buyer app's answer to a recon we started. Nothing is sent back. */
const createOnRecon = ({ orders, settlements }) => async ({ context, message }) => {
  for (const entry of Array.isArray(message?.orders) ? message.orders : []) {
    const order = await orders.findById(context, entry?.id);
    if (!order) continue;
    const outcome = outcomeOf(entry);
    await settlements.saveReconciliation({ transactionId: context.transaction_id, messageId: context.message_id, orderId: order.orderId, startedBy: "RECEIVER",
      accord: outcome.accord, dueDate: outcome.dueDate, differences: outcome.differences });
  }
  return null;
};

module.exports = { createRecon, createOnRecon };
