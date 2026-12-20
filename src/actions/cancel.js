const { keepNone } = require("../orders/cancellation");
const { cancellationReply } = require("./cancellationReply");

const createCancel = ({ orders }) => async ({ context, message }) => cancellationReply(orders, context, {
  orderId: message?.order_id,
  type: message?.descriptor?.code,
  reasonId: message?.cancellation_reason_id,
  keepFor: keepNone,
});

module.exports = { createCancel };
