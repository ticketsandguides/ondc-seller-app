/**
 * The same rule as the website: more than 7 days before the start 100% back, from 7 days down to 72 hours 50%, inside 72 hours nothing.
 * Cancelling closes when the visit day starts (India time). An order without a date gets 50%, as an undated booking does on the website.
 */
const HOUR = 3600 * 1000;
const FULL_REFUND_HOURS = 7 * 24;
const HALF_REFUND_HOURS = 72;

function refundTerms(visitDate, now = new Date()) {
  if (!visitDate) return { open: true, refundShare: 0.5 };
  const hours = (new Date(`${visitDate}T00:00:00+05:30`) - now) / HOUR;
  return { open: hours > 0, refundShare: hours > FULL_REFUND_HOURS ? 1 : hours >= HALF_REFUND_HOURS ? 0.5 : 0 };
}

/** the rule in the form ONDC carries it */
const cancellationTerms = () => [["P7D", "0"], ["PT72H", "50"], ["PT0H", "100"]].map(([duration, percentage]) => ({
  cancellation_fee: { percentage },
  fulfillment_state: { descriptor: { code: "CONFIRMED" } },
  cancel_by: { label: "DURATION", duration },
  cancellation_eligible: true,
}));

module.exports = { refundTerms, cancellationTerms };
