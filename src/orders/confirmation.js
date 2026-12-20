/** Whether a confirm may become an order. Pure: the request and the quote it must match. */
const { refuse } = require("./errors");
const { billingOf } = require("./billing");
const { toPaise } = require("./money");

function checkConfirmation(request, quote, now = new Date()) {
  const billing = billingOf(request?.billing);
  if (!billing) return refuse("billing");
  const wanted = (request.items || []).map((i) => `${i.id}:${i.quantity?.selected?.count}`).sort().join();
  if (!quote || now > quote.validUntil || wanted !== quote.lines.map((l) => `${l.catalogItemId}:${l.quantity}`).sort().join()) return refuse("quoteExpired");
  const payment = request.payments?.[0];
  const reference = payment?.params?.transaction_id;
  if (payment?.status !== "PAID" || payment.collected_by !== "BAP" || typeof reference !== "string" || !reference
      || toPaise(payment.params.amount) !== toPaise(quote.totalAmount)) return refuse("payment");
  return { confirmation: { billing, paymentReference: reference.slice(0, 200), paidAmount: quote.totalAmount } };
}

module.exports = { checkConfirmation };
