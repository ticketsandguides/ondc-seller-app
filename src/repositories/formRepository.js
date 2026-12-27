const createFormRepository = (pool) => ({
  /** keeps one visitor's answers and returns the submission id the buyer app quotes back */
  async save(formId, visitor) {
    const { rows } = await pool.query(
      `INSERT INTO visitor_form_submissions (form_id, visitor_name, visitor_age, visitor_gender, visitor_email, visitor_phone)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING submission_id`,
      [formId, visitor.name, visitor.age, visitor.gender, visitor.email, visitor.phone]
    );
    return rows[0].submission_id;
  },

  /** ties a submission to the buyer app's transaction it is used in; false when there is no such submission or it belongs to another transaction */
  async attach(context, submissionId) {
    if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return false;
    const { rowCount } = await pool.query(
      `UPDATE visitor_form_submissions SET transaction_id = $2, buyer_app_id = $3
        WHERE submission_id = $1 AND (transaction_id IS NULL OR (transaction_id = $2 AND buyer_app_id = $3))`,
      [submissionId, context.transaction_id, context.bap_id]
    );
    return rowCount === 1;
  },

  /** the visitor of this buyer app's transaction, or null */
  async forTransaction(context) {
    const { rows } = await pool.query(
      `SELECT visitor_name, visitor_age, visitor_gender, visitor_email, visitor_phone FROM visitor_form_submissions
        WHERE transaction_id = $1 AND buyer_app_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [context.transaction_id, context.bap_id]
    );
    const row = rows[0];
    return row ? { name: row.visitor_name, age: row.visitor_age, gender: row.visitor_gender, email: row.visitor_email, phone: row.visitor_phone } : null;
  },

  /** personal details are not kept for ever */
  async purgeOlderThan(days) {
    const { rowCount } = await pool.query("DELETE FROM visitor_form_submissions WHERE created_at < now() - ($1 || ' days')::interval", [String(days)]);
    return rowCount;
  },
});

module.exports = { createFormRepository };
