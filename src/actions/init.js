const { offerMessage } = require("../orders/orderMessage");
const { cancellationTerms } = require("../orders/cancellationPolicy");
const { billingOf } = require("../orders/billing");
const { refuse } = require("../orders/errors");
const { refused } = require("./select");

/** billing details are checked and echoed; they are kept with the order only once it is confirmed */
const createInit = (quoteFor) => async ({ context, message }) => {
  const billing = billingOf(message?.order?.billing);
  if (!billing) return refused(message?.order, refuse("billing").error);
  const { quote, error } = await quoteFor(context, message.order);
  if (error) return refused(message.order, error);
  return {
    message: offerMessage(quote, {
      billing,
      payments: [{ id: "PA1", collected_by: "BAP", status: "NOT_PAID", type: "PRE_ORDER" }],
      cancellation_terms: cancellationTerms(),
    }),
  };
};

module.exports = { createInit };
