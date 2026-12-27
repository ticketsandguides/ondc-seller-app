/** What TAG has been paid for orders (settlement receipts), and the outcome of each reconciliation with the buyer app that collected the money. */
function createSettlementRepository(pool) {
  return {
    /** TAG's records of receipts for the given settlement ids: a Map of id to { status, amount, refNo } */
    async receiptsById(ids) {
      const { rows } = await pool.query("SELECT settlement_id, receipt_status, amount, settlement_ref_no FROM settlement_receipts WHERE settlement_id = ANY($1)", [ids.map(String)]);
      return new Map(rows.map((r) => [r.settlement_id, { status: r.receipt_status, amount: r.amount === null ? null : Number(r.amount), refNo: r.settlement_ref_no }]));
    },

    async receiptsForOrder(orderId) {
      const { rows } = await pool.query(
        "SELECT settlement_id, receipt_status, amount, settlement_ref_no FROM settlement_receipts WHERE order_id = $1 ORDER BY updated_at, settlement_id", [String(orderId)]);
      return rows.map((r) => ({ settlementId: r.settlement_id, status: r.receipt_status, amount: r.amount === null ? null : Number(r.amount), refNo: r.settlement_ref_no }));
    },

    /** a settlement belongs to one order for good: recording it for another order is refused */
    async saveReceipt({ settlementId, orderId, status, amount, refNo }) {
      const { rowCount } = await pool.query(
        `INSERT INTO settlement_receipts (settlement_id, order_id, receipt_status, amount, settlement_ref_no) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (settlement_id) DO UPDATE SET receipt_status = EXCLUDED.receipt_status, amount = EXCLUDED.amount, settlement_ref_no = EXCLUDED.settlement_ref_no, updated_at = now()
         WHERE settlement_receipts.order_id = EXCLUDED.order_id`,
        [String(settlementId), String(orderId), status, amount ?? null, refNo || null]
      );
      if (!rowCount) throw new Error(`settlement ${settlementId} belongs to another order`);
    },

    async saveReconciliation({ transactionId, messageId, orderId, startedBy, accord, dueDate, differences }) {
      await pool.query(
        `INSERT INTO reconciliations (transaction_id, message_id, order_id, started_by, recon_accord, due_date, differences) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (message_id, order_id) DO NOTHING`,
        [transactionId, messageId, String(orderId), startedBy, accord, dueDate || null, JSON.stringify(differences || {})]
      );
    },

    async reconciliationsForOrder(orderId) {
      const { rows } = await pool.query(
        "SELECT message_id, started_by, recon_accord, to_char(due_date, 'YYYY-MM-DD') AS due_date, differences, reconciled_at FROM reconciliations WHERE order_id = $1 ORDER BY reconciled_at DESC LIMIT 50", [String(orderId)]);
      return rows.map((r) => ({ messageId: r.message_id, startedBy: r.started_by, accord: r.recon_accord, dueDate: r.due_date, differences: r.differences, at: r.reconciled_at.toISOString() }));
    },
  };
}

module.exports = { createSettlementRepository };
