const { cancellationTerms } = require("../orders/cancellationPolicy");
const { termsTags } = require("../catalog/build");
const { billingOf } = require("../orders/billing");
const { refuse } = require("../orders/errors");
const { refused } = require("./select");

/** billing details are checked and echoed; they are kept with the order only once it is confirmed */
const createInit = (config, quoteFor, { offerMessage }) => async ({ context, message }) => {
  const billing = billingOf(message?.order?.billing);
  if (!billing) return refused(message?.order, refuse("billing").error);
  const { quote, error } = await quoteFor(context, message.order);
  if (error) return refused(message.order, error);
  return {
    message: offerMessage(quote, {
      billing,
      payments: [{ id: "PA1", collected_by: "BAP", status: "NOT-PAID", type: "PRE_ORDER" }],
      tags: termsTags((message.order.tags || []).find((t) => t.descriptor?.code === "BAP_TERMS"), config, { settlement: false }),
      cancellation_terms: cancellationTerms(),
    }),
  };
};

module.exports = { createInit };
