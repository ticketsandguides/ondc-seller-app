const createQuoteRepository = (pool) => ({
  /** the quote and its lines are saved together or not at all; returns the quote id */
  async saveQuote(context, quote) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "INSERT INTO quotes (transaction_id, message_id, visit_date, total_amount, valid_until) VALUES ($1, $2, $3, $4, $5) RETURNING quote_id",
        [context.transaction_id, context.message_id, quote.visitDate, quote.totalAmount, quote.validUntil]
      );
      for (const line of quote.lines) {
        await client.query(
          `INSERT INTO quote_lines (quote_id, catalog_item_id, tag_listing_id, ticket_type, quantity, unit_price, line_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [rows[0].quote_id, line.catalogItemId, line.listingId, line.ticketType, line.quantity, line.unitPrice, line.lineAmount]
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
});

module.exports = { createQuoteRepository };
