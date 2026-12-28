/** Orders are only ever read or changed for the buyer app that placed them. */
const ORDER_SQL = `SELECT o.order_id, o.order_status, to_char(o.visit_date, 'YYYY-MM-DD') AS visit_date, to_char(o.visit_time, 'HH24:MI') AS visit_time, o.entry_code, o.billing_name, o.billing_email,
    o.billing_phone, o.buyer_payment_reference, o.paid_amount, o.buyer_app_terms, o.listing_view, o.created_at, o.updated_at, o.tag_booking_id,
    t.transaction_id AS buyer_transaction_id, t.buyer_app_id, t.buyer_app_uri, t.city_code
  FROM orders o JOIN buyer_transactions t USING (transaction_id)`;
const BY_BUYER = `${ORDER_SQL} WHERE t.buyer_app_id = $1`;

async function readOrder(db, row) {
  if (!row) return null;
  const lines = await db.query(
    "SELECT catalog_item_id, tag_listing_id, listing_title, ticket_type, quantity, cancelled_quantity, unit_price FROM order_lines WHERE order_id = $1 ORDER BY order_line_id",
    [row.order_id]
  );
  const cancellations = await db.query("SELECT cancellation_reason_id, cancelled_by, refund_amount, fee_amount FROM order_cancellations WHERE order_id = $1 ORDER BY cancellation_id", [row.order_id]);
  return {
    orderId: row.order_id,
    transactionId: row.buyer_transaction_id,
    tagBookingId: row.tag_booking_id,
    buyerApp: { id: row.buyer_app_id, uri: row.buyer_app_uri, city: row.city_code },
    status: row.order_status,
    visitDate: row.visit_date,
    visitTime: row.visit_time,
    entryCode: row.entry_code,
    billing: { name: row.billing_name, ...(row.billing_email ? { email: row.billing_email } : {}), ...(row.billing_phone ? { phone: row.billing_phone } : {}) },
    paymentReference: row.buyer_payment_reference,
    paidAmount: row.paid_amount,
    buyerAppTerms: row.buyer_app_terms,
    view: row.listing_view,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    lines: lines.rows.map((l) => ({ catalogItemId: l.catalog_item_id, listingId: l.tag_listing_id, title: l.listing_title, ticketType: l.ticket_type,
      quantity: l.quantity, cancelledQuantity: l.cancelled_quantity, unitPrice: l.unit_price })),
    cancellations: cancellations.rows.map((c) => ({ reasonId: c.cancellation_reason_id, cancelledBy: c.cancelled_by, refundAmount: c.refund_amount, feeAmount: c.fee_amount })),
  };
}

function createOrderRepository(pool) {
  const inTransaction = async (work) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };

  const findByTransaction = async (context) =>
    readOrder(pool, (await pool.query(`${BY_BUYER} AND o.transaction_id = $2`, [context.bap_id, context.transaction_id])).rows[0]);

  return {
    findByTransaction,

    /** an order of any buyer app: for TAG's own staff (reconciliation), never for a buyer app's request */
    async findAnywhere(orderId) {
      return readOrder(pool, (await pool.query(`${ORDER_SQL} WHERE o.order_id = $1`, [String(orderId)])).rows[0]);
    },

    /** the entry ticket was claimed at the gate: an active order becomes completed (and can no longer be cancelled) */
    async markCompleted(orderId) {
      const done = await pool.query("UPDATE orders SET order_status = 'COMPLETED', updated_at = now() WHERE order_id = $1 AND order_status = 'ACTIVE'", [String(orderId)]);
      return done.rowCount === 1;
    },

    async findById(context, orderId) {
      return readOrder(pool, (await pool.query(`${BY_BUYER} AND o.order_id = $2`, [context.bap_id, String(orderId)])).rows[0]);
    },

    /** one order per transaction: a second confirm gets the order that already exists */
    async createOrder(context, order) {
      await inTransaction(async (client) => {
        const inserted = await client.query(
          `INSERT INTO orders (order_id, transaction_id, quote_id, visit_date, visit_time, entry_code, billing_name, billing_email, billing_phone,
                               buyer_payment_reference, paid_amount, buyer_app_terms, tag_booking_id, listing_view)
           VALUES ($1, $2, $3, $4, $13, $5, $6, $7, $8, $9, $10, $11, $12, $14) ON CONFLICT (transaction_id) DO NOTHING`,
          [order.orderId, context.transaction_id, order.quoteId, order.visitDate, order.entryCode, order.billing.name, order.billing.email || null,
            order.billing.phone || null, order.paymentReference, order.paidAmount, order.buyerAppTerms ? JSON.stringify(order.buyerAppTerms) : null, order.tagBookingId, order.visitTime || null, order.view ? JSON.stringify(order.view) : null]
        );
        if (!inserted.rowCount) return;
        for (const line of order.lines) {
          await client.query(
            "INSERT INTO order_lines (order_id, catalog_item_id, tag_listing_id, listing_title, ticket_type, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            [order.orderId, line.catalogItemId, line.listingId, line.title, line.ticketType, line.quantity, line.unitPrice]
          );
        }
      });
      return findByTransaction(context);
    },

    /**
     * Runs decide(order) while the order row is locked, so two cancellations cannot both be paid out.
     * decide returns { cancellation } to carry it out, or anything else to change nothing.
     */
    async changeOrder(context, orderId, reasonId, decide) {
      return inTransaction(async (client) => {
        const find = async () => (await client.query(`${BY_BUYER} AND o.order_id = $2 FOR UPDATE OF o`, [context.bap_id, String(orderId)])).rows[0];
        const order = await readOrder(client, await find());
        if (!order) return { order: null };
        const plan = (await decide(order))?.cancellation;
        if (!plan) return { order };
        for (const line of plan.lines) {
          await client.query("UPDATE order_lines SET cancelled_quantity = cancelled_quantity + $3 WHERE order_id = $1 AND catalog_item_id = $2", [order.orderId, line.catalogItemId, line.quantity]);
        }
        await client.query("INSERT INTO order_cancellations (order_id, cancellation_reason_id, refund_amount, fee_amount, cancelled_by) VALUES ($1, $2, $3, $4, $5)",
          [order.orderId, reasonId || null, plan.refundAmount, plan.feeAmount, plan.cancelledBy || "CONSUMER"]);
        await client.query("UPDATE orders SET order_status = $2, updated_at = now() WHERE order_id = $1", [order.orderId, plan.cancelsOrder ? "CANCELLED" : "ACTIVE"]);
        return { order: await readOrder(client, await find()) };
      });
    },

    async saveRatings(orderId, ratings) {
      for (const rating of ratings) {
        await pool.query(
          `INSERT INTO order_ratings (order_id, rating_category, rated_id, rating_value) VALUES ($1, $2, $3, $4)
           ON CONFLICT (order_id, rating_category, rated_id) DO UPDATE SET rating_value = EXCLUDED.rating_value, rated_at = now()`,
          [orderId, rating.category, rating.ratedId, rating.value]
        );
      }
    },
  };
}

module.exports = { createOrderRepository };
