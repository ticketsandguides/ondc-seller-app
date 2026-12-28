/** Issues are only ever read or changed for the buyer app that raised them (the admin side reads them by id). */
const ISSUE_SQL = `SELECT i.issue_id, i.transaction_id, i.order_id, i.issue_status, i.issue_level, i.category_code, i.short_desc, i.long_desc, i.complainant_id, i.source_id,
    i.expected_response_time, i.expected_resolution_time, i.last_action_id, i.raised_by, i.actors, i.refs, i.created_at, i.updated_at,
    t.buyer_app_id, t.buyer_app_uri, t.city_code
  FROM issues i JOIN buyer_transactions t USING (transaction_id)`;

async function readIssue(db, row) {
  if (!row) return null;
  const actions = await db.query(
    "SELECT action_id, action_code, action_name, short_desc, ref_id, ref_type, action_by, details, acted_at FROM issue_actions WHERE issue_id = $1 ORDER BY acted_at, action_id", [row.issue_id]);
  const resolutions = await db.query(
    "SELECT resolution_id, resolution_code, ref_id, short_desc, proposed_by, refund_amount, updated_at FROM issue_resolutions WHERE issue_id = $1 ORDER BY resolution_id", [row.issue_id]);
  return {
    issueId: row.issue_id, transactionId: row.transaction_id, orderId: row.order_id, status: row.issue_status, level: row.issue_level,
    categoryCode: row.category_code, shortDesc: row.short_desc, longDesc: row.long_desc, complainantId: row.complainant_id, sourceId: row.source_id,
    expectedResponseTime: row.expected_response_time, expectedResolutionTime: row.expected_resolution_time, lastActionId: row.last_action_id, raisedBy: row.raised_by,
    actors: row.actors, refs: row.refs, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
    buyerApp: { id: row.buyer_app_id, uri: row.buyer_app_uri, city: row.city_code },
    actions: actions.rows.map((a) => ({ id: a.action_id, code: a.action_code, name: a.action_name, shortDesc: a.short_desc, refId: a.ref_id, refType: a.ref_type,
      actionBy: a.action_by, details: a.details, at: a.acted_at.toISOString() })),
    resolutions: resolutions.rows.map((r) => ({ id: r.resolution_id, code: r.resolution_code, refId: r.ref_id, shortDesc: r.short_desc, proposedBy: r.proposed_by,
      refundAmount: r.refund_amount === null ? null : Number(r.refund_amount), at: r.updated_at.toISOString() })),
  };
}

function createIssueRepository(pool) {
  return {
    async findForBuyer(context, issueId) {
      return readIssue(pool, (await pool.query(`${ISSUE_SQL} WHERE i.issue_id = $1 AND t.buyer_app_id = $2`, [String(issueId), context.bap_id])).rows[0]);
    },

    async findById(issueId) {
      return readIssue(pool, (await pool.query(`${ISSUE_SQL} WHERE i.issue_id = $1`, [String(issueId)])).rows[0]);
    },

    async list({ status } = {}) {
      const { rows } = await pool.query(`${ISSUE_SQL} WHERE ($1::text IS NULL OR i.issue_status = $1) ORDER BY i.updated_at DESC LIMIT 200`, [status || null]);
      return Promise.all(rows.map((row) => readIssue(pool, row)));
    },

    /** the issue and everything new in it are saved together or not at all */
    async save(issue) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const saved = await client.query(
          `INSERT INTO issues (issue_id, transaction_id, order_id, issue_status, issue_level, category_code, short_desc, long_desc, complainant_id, source_id,
                               expected_response_time, expected_resolution_time, last_action_id, actors, refs, raised_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           ON CONFLICT (issue_id) DO UPDATE SET issue_status = EXCLUDED.issue_status, issue_level = EXCLUDED.issue_level, last_action_id = EXCLUDED.last_action_id,
             actors = EXCLUDED.actors, updated_at = now()
           WHERE issues.transaction_id = EXCLUDED.transaction_id`,
          [issue.issueId, issue.transactionId, issue.orderId, issue.status, issue.level, issue.categoryCode, issue.shortDesc, issue.longDesc, issue.complainantId, issue.sourceId,
            issue.expectedResponseTime, issue.expectedResolutionTime, issue.lastActionId, JSON.stringify(issue.actors), JSON.stringify(issue.refs), issue.raisedBy || "BUYER"]
        );
        if (!saved.rowCount) throw new Error(`issue ${issue.issueId} belongs to another transaction`);
        for (const a of issue.actions) {
          await client.query(
            `INSERT INTO issue_actions (issue_id, action_id, action_code, action_name, short_desc, ref_id, ref_type, action_by, details, acted_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (issue_id, action_id) DO NOTHING`,
            [issue.issueId, a.id, a.code, a.name || null, a.shortDesc || null, a.refId || null, a.refType || null, a.actionBy || null, JSON.stringify(a.details || {}), a.at]
          );
        }
        for (const r of issue.resolutions) {
          await client.query(
            `INSERT INTO issue_resolutions (issue_id, resolution_id, resolution_code, ref_id, short_desc, proposed_by, refund_amount, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (issue_id, resolution_id) DO NOTHING`,
            [issue.issueId, r.id, r.code, r.refId || null, r.shortDesc || null, r.proposedBy || null, r.refundAmount, r.at]
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

module.exports = { createIssueRepository };
