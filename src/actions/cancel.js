const { keepNone } = require("../orders/cancellation");
const { cancellationReply } = require("./cancellationReply");

const createCancel = ({ orders }, tag) => async ({ context, message }) => cancellationReply(orders, tag, context, {
  orderId: message?.order_id,
  type: message?.descriptor?.code,
  reasonId: message?.cancellation_reason_id,
  keepFor: keepNone,
});

module.exports = { createCancel };
