const { checkConfirmation } = require("../orders/confirmation");
const { orderIdFor, authorizationFor } = require("../orders/entryTicket");
const { refuse } = require("../orders/errors");
const { refused } = require("./select");

/** who the tickets are for: the visitor details the buyer app collected with our form, else the billing details of the order */
const contactOf = async (forms, context, billing) => (await forms.forTransaction(context)) || billing;

/**
 * The payment was collected by the buyer app; its signed statement must match the quote to the paisa. The tickets are booked in TAG
 * first: if TAG will not book them (sold out, price changed), there is no order.
 */
const createConfirm = (config, { quotes, orders, forms }, tag, { orderMessage }) => async ({ context, message }) => {
  let order = await orders.findByTransaction(context);
  if (!order) {
    // the money is collected by the buyer app: confirm can be limited to named ones (APPROVED_BUYER_APPS)
    if (config.approvedBuyerApps?.length && !config.approvedBuyerApps.includes(context.bap_id)) return refused(message?.order, refuse("buyerNotApproved").error);
    const quote = await quotes.latestQuote(context);
    const { confirmation, error } = checkConfirmation(message?.order, quote);
    if (error) return refused(message?.order, error);
    const orderId = orderIdFor(context);
    const count = (type) => quote.lines.find((l) => l.ticketType === type)?.quantity || 0;
    const booking = await tag.book({
      orderId,
      listingId: quote.lines[0].listingId,
      visitDate: quote.visitDate,
      timeSlot: quote.visitTime,
      adults: count("ADULT"),
      children: count("CHILD"),
      contact: await contactOf(forms, context, confirmation.billing),
      paidAmount: Number(confirmation.paidAmount),
    });
    if (!booking.ok) return refused(message.order, refuse(booking.reason === "price" ? "quoteExpired" : "unavailable").error);
    order = await orders.createOrder(context, {
      ...confirmation,
      orderId,
      tagBookingId: booking.bookingId,
      entryCode: booking.qrPayload,
      quoteId: quote.quoteId,
      visitDate: quote.visitDate,
      visitTime: quote.visitTime,
      buyerAppTerms: message.order.tags,
      view: quote.view,
      lines: quote.lines,
    });
  }
  const reply = { message: orderMessage(order, { authorization: await authorizationFor(order) }) };
  // the reply above is the booking as it was confirmed; for a certification buyer app the visit is then taken as made, so its next status call finds the order completed
  if (config.certificationBuyerApps?.includes(context.bap_id)) await orders.markCompleted(order.orderId);
  return reply;
};

module.exports = { createConfirm };
