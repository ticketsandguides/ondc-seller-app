const { refuse } = require("../orders/errors");

const CATEGORIES = ["ITEM", "ORDER", "FULFILLMENT", "PROVIDER", "AGENT"];

/** /rating: saved when valid. No on_rating follows a good rating (the buyer app only accepts on_rating as an error), so the handler replies only with an error. */
const createRating = ({ orders }) => async ({ context, message }) => {
  const order = message?.order_id ? await orders.findById(context, message.order_id) : await orders.findByTransaction(context);
  if (!order) return { message: {}, error: refuse("unknownOrder").error };
  const ratings = (Array.isArray(message?.ratings) ? message.ratings : []).map((r) => ({
    category: r.rating_category, ratedId: String(r.id ?? order.orderId).slice(0, 100), value: Number(r.value),
  }));
  if (!ratings.length || ratings.some((r) => !CATEGORIES.includes(r.category) || !(r.value >= 1 && r.value <= 5))) {
    return { message: { order_id: order.orderId }, error: refuse("rating").error };
  }
  await orders.saveRatings(order.orderId, ratings);
  return null; // a rating that is taken ends at the ACK: on_rating is sent only when it is refused
};

module.exports = { createRating };
