const createMessageRepository = (pool) => ({
  /** false when this exact request was received before */
  async recordIncoming(context, payload) {
    await pool.query(
      `INSERT INTO buyer_transactions (transaction_id, buyer_app_id, buyer_app_uri, city_code) VALUES ($1, $2, $3, $4)
       ON CONFLICT (transaction_id) DO UPDATE SET last_activity_at = now()`,
      [context.transaction_id, context.bap_id, context.bap_uri, context.location?.city?.code || null]
    );
    const result = await pool.query(
      `INSERT INTO network_messages (transaction_id, message_id, action, direction, delivery_status, payload)
       VALUES ($1, $2, $3, 'INCOMING', 'RECEIVED', $4) ON CONFLICT (transaction_id, message_id, action, direction) DO NOTHING`,
      [context.transaction_id, context.message_id, context.action, payload]
    );
    return result.rowCount === 1;
  },

  /** a conversation TAG starts itself (a recon): it has to exist before its messages are recorded */
  async startTransaction(context) {
    await pool.query(
      `INSERT INTO buyer_transactions (transaction_id, buyer_app_id, buyer_app_uri, city_code) VALUES ($1, $2, $3, $4) ON CONFLICT (transaction_id) DO NOTHING`,
      [context.transaction_id, context.bap_id, context.bap_uri, context.location?.city?.code || null]
    );
  },

  /** the request a buyer app sent in a conversation: its context and message */
  async findIncoming(transactionId, action) {
    const row = (await pool.query("SELECT payload FROM network_messages WHERE transaction_id = $1 AND action = $2 AND direction = 'INCOMING' ORDER BY recorded_at DESC LIMIT 1", [transactionId, action])).rows[0];
    return row ? (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) : null;
  },

  async purgeOlderThan(days) {
    return (await pool.query("DELETE FROM network_messages WHERE recorded_at < now() - make_interval(days => $1)", [days])).rowCount;
  },

  async recordOutgoing(context, action, payload, failureReason = null) {
    await pool.query(
      `INSERT INTO network_messages (transaction_id, message_id, action, direction, delivery_status, failure_reason, payload)
       VALUES ($1, $2, $3, 'OUTGOING', $4, $5, $6)
       ON CONFLICT (transaction_id, message_id, action, direction) DO UPDATE SET delivery_status = EXCLUDED.delivery_status, failure_reason = EXCLUDED.failure_reason`,
      [context.transaction_id, context.message_id, action, failureReason ? "FAILED" : "SENT", failureReason, payload]
    );
  },
});

module.exports = { createMessageRepository };
