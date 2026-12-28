/** What cancelling costs. Pure: the order, how many tickets of each item are to remain, and the time. */
const { refuse } = require("./errors");
const { refundTerms } = require("./cancellationPolicy");
const { toPaise, toRupees } = require("./money");

/** keep: Map of catalog_item_id -> tickets that remain; an item not named keeps all of its tickets */
function planCancellation(order, keep, now = new Date()) {
  if (order.status !== "ACTIVE") return refuse("cancellationNotAllowed");
  const terms = refundTerms(order.visitDate, now);
  if (!terms.open) return refuse("cancellationClosed");

  const lines = [];
  for (const [itemId, remaining] of keep) {
    const line = order.lines.find((l) => l.catalogItemId === itemId);
    const active = line ? line.quantity - line.cancelledQuantity : 0;
    if (!line || !Number.isInteger(remaining) || remaining < 0 || remaining > active) return refuse("cancellationNotAllowed");
    if (remaining < active) lines.push({ catalogItemId: itemId, quantity: active - remaining, valuePaise: toPaise(line.unitPrice) * (active - remaining) });
  }
  if (!lines.length) return refuse("cancellationNotAllowed");

  const value = lines.reduce((sum, l) => sum + l.valuePaise, 0);
  // what was paid for those tickets includes their share of any GST
  const sold = order.lines.reduce((sum, l) => sum + toPaise(l.unitPrice) * l.quantity, 0);
  const paid = order.paidAmount === undefined ? value : Math.round((toPaise(order.paidAmount) * value) / sold);
  const refund = Math.round(paid * terms.refundShare);
  const left = order.lines.reduce((sum, l) => sum + l.quantity - l.cancelledQuantity, 0) - lines.reduce((sum, l) => sum + l.quantity, 0);
  return { cancellation: { lines, refundAmount: toRupees(refund), feeAmount: toRupees(paid - refund), cancelsOrder: left === 0, ticketsLeft: left } };
}

/** TAG cancels the whole order itself (a closed venue, say): every remaining ticket, refunded in full with no charge */
function planProviderCancellation(order) {
  const lines = order.lines.filter((l) => l.quantity > l.cancelledQuantity).map((l) => ({ catalogItemId: l.catalogItemId, quantity: l.quantity - l.cancelledQuantity, valuePaise: toPaise(l.unitPrice) * (l.quantity - l.cancelledQuantity) }));
  if (order.status !== "ACTIVE" || !lines.length) return refuse("cancellationNotAllowed");
  const sold = order.lines.reduce((sum, l) => sum + toPaise(l.unitPrice) * l.quantity, 0);
  const value = lines.reduce((sum, l) => sum + l.valuePaise, 0);
  const paid = order.paidAmount === undefined ? value : Math.round((toPaise(order.paidAmount) * value) / sold);
  return { cancellation: { lines, refundAmount: toRupees(paid), feeAmount: 0, cancelsOrder: true, ticketsLeft: 0, cancelledBy: "PROVIDER" } };
}

/** every remaining ticket */
const keepNone = (order) => new Map(order.lines.filter((l) => l.quantity > l.cancelledQuantity).map((l) => [l.catalogItemId, 0]));

module.exports = { planCancellation, planProviderCancellation, keepNone };
