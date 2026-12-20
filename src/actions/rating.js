const { refuse } = require("../orders/errors");

const CATEGORIES = ["ITEM", "ORDER", "FULFILLMENT", "PROVIDER", "AGENT"];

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
  return { message: { order_id: order.orderId, ratings: message.ratings, ...(message.rating_entity ? { rating_entity: message.rating_entity } : {}) } };
};

module.exports = { createRating };
