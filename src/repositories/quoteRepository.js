const createQuoteRepository = (pool) => ({
  /** the quote and its lines are saved together or not at all; returns the quote id */
  async saveQuote(context, quote) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "INSERT INTO quotes (transaction_id, message_id, visit_date, visit_time, total_amount, valid_until, listing_view) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING quote_id",
        [context.transaction_id, context.message_id, quote.visitDate, quote.visitTime, quote.totalAmount, quote.validUntil, quote.view ? JSON.stringify(quote.view) : null]
      );
      for (const line of quote.lines) {
        await client.query(
          `INSERT INTO quote_lines (quote_id, catalog_item_id, tag_listing_id, ticket_type, quantity, unit_price, line_amount, listing_title)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [rows[0].quote_id, line.catalogItemId, line.listingId, line.ticketType, line.quantity, line.unitPrice, line.lineAmount, line.title]
        );
      }
      await client.query("COMMIT");
      return rows[0].quote_id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  /** the newest quote of this buyer app's transaction, or null */
  async latestQuote(context) {
    const { rows } = await pool.query(
      `SELECT q.quote_id, to_char(q.visit_date, 'YYYY-MM-DD') AS visit_date, to_char(q.visit_time, 'HH24:MI') AS visit_time, q.total_amount, q.valid_until, q.listing_view
         FROM quotes q JOIN buyer_transactions t USING (transaction_id)
        WHERE q.transaction_id = $1 AND t.buyer_app_id = $2
        ORDER BY q.created_at DESC LIMIT 1`,
      [context.transaction_id, context.bap_id]
    );
    if (!rows[0]) return null;
    const lines = await pool.query(
      "SELECT catalog_item_id, tag_listing_id, ticket_type, quantity, unit_price, listing_title FROM quote_lines WHERE quote_id = $1 ORDER BY quote_line_id",
      [rows[0].quote_id]
    );
    return {
      quoteId: rows[0].quote_id,
      visitDate: rows[0].visit_date,
      visitTime: rows[0].visit_time,
      totalAmount: rows[0].total_amount,
      validUntil: rows[0].valid_until,
      view: rows[0].listing_view,
      lines: lines.rows.map((l) => ({ catalogItemId: l.catalog_item_id, listingId: l.tag_listing_id, ticketType: l.ticket_type, quantity: l.quantity, unitPrice: l.unit_price, title: l.listing_title })),
    };
  },
});

module.exports = { createQuoteRepository };
