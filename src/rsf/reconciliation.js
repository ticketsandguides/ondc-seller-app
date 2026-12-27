/**
 * Reconciliation (ONDC RSF 2.1.0): the buyer app that collected the money and TAG, who receives it, compare what each says an order settles to.
 * Money is compared in whole paise. TAG's books for an order are what was paid, less what was refunded, less the buyer app's finder fee.
 * TDS, TCS and withholding are the collector's: they are carried back as sent and never counted as a difference.
 */
const { toPaise, toRupees } = require("../orders/money");

const STATUSES = ["SETTLED", "PENDING", "TO_BE_INITIATED"];
const money = (paise) => ({ currency: "INR", value: toRupees(paise) });
const paiseOf = (amount) => toPaise(amount?.value ?? 0);
const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
const signed = (paise) => toRupees(paise);

/** the buyer finder fee the buyer app set in its terms: { percent } or { fixed } in rupees; none when it set none */
function finderFee(terms) {
  const group = (Array.isArray(terms) ? terms : []).find((t) => t.descriptor?.code === "BAP_TERMS");
  const value = (code) => group?.list?.find((e) => e.descriptor?.code === code)?.value;
  const amount = Number(value("BUYER_FINDER_FEES_PERCENTAGE"));
  if (!Number.isFinite(amount) || amount <= 0) return { percent: 0 };
  return String(value("BUYER_FINDER_FEES_TYPE") || "percent").toLowerCase() === "amount" ? { fixed: amount } : { percent: amount };
}

/** what TAG's records say for an order, in paise */
function booksOf(order) {
  const paid = toPaise(order.paidAmount);
  const refunded = sum(order.cancellations || [], (c) => toPaise(c.refundAmount));
  const net = Math.max(paid - refunded, 0);
  const fee = finderFee(order.buyerAppTerms);
  const commission = net === 0 ? 0 : fee.fixed !== undefined ? Math.min(toPaise(fee.fixed), net) : Math.round((net * (fee.percent || 0)) / 100);
  return { paid, refunded, net, commission, receivable: net - commission };
}

const istDay = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
const tomorrow = (now) => istDay(new Date(now.getTime() + 86400000));

/**
 * The answer (on_recon) to one order of the collector's /recon.
 * receipts: TAG's records of what it was paid, by settlement id. The difference between the two sides is on the last settlement that is not yet settled,
 * because the collector sends order-level figures across settlements.
 */
/** the collector's own view of a settlement: collector_status in RSF 2.1 (older senders put it in receiver_status or status) */
const collectorStatusOf = (s) => [s.collector_status, s.receiver_status, s.status].find((v) => STATUSES.includes(v)) || "PENDING";

function answerOrder(order, incoming, receipts, now = new Date()) {
  const books = booksOf(order);
  const theirs = Array.isArray(incoming.settlements) ? incoming.settlements : [];
  const theirAmount = sum(theirs, (s) => paiseOf(s.amount)), theirCommission = sum(theirs, (s) => paiseOf(s.commission ?? s.commision));
  const amountDiff = books.receivable - theirAmount, commissionDiff = books.commission - theirCommission;
  const carrier = [...theirs].reverse().find((s) => collectorStatusOf(s) !== "SETTLED") || theirs[theirs.length - 1];

  let statusesAgree = true;
  const settlements = theirs.map((s) => {
    const receipt = receipts.get(String(s.id));
    const theirStatus = collectorStatusOf(s);
    // TAG says SETTLED only when its finance has recorded the money; anything else it has not seen is still pending
    const ourStatus = receipt ? receipt.status : theirStatus === "SETTLED" ? "PENDING" : theirStatus;
    if (ourStatus !== theirStatus) statusesAgree = false;
    const mine = s === carrier;
    const pair = (amount, diff) => ({ ...amount, diff_value: signed(diff) });
    return {
      id: String(s.id),
      ...(s.payment_id ? { payment_id: s.payment_id } : {}),
      collector_status: theirStatus,
      receiver_status: ourStatus,
      amount: pair(mine ? money(paiseOf(s.amount) + amountDiff) : (s.amount || money(0)), mine ? amountDiff : 0),
      commision: pair(mine ? money(paiseOf(s.commission ?? s.commision) + commissionDiff) : (s.commission || s.commision || money(0)), mine ? commissionDiff : 0),
      withholding_amount: pair(s.withholding_amount || money(0), 0),
      tcs: pair(s.tcs || money(0), 0),
      tds: pair(s.tds || money(0), 0),
      ...(s.delay_amount ? { delay_amount: pair(s.delay_amount, 0) } : {}),
      ...(Array.isArray(s.adjustment_amount) ? { adjustment_amount: s.adjustment_amount.map((a) => ({ ...a, diff_value: "0.00" })) } : {}),
      ...(s.settlement_ref_no ? { settlement_ref_no: s.settlement_ref_no } : {}),
      updated_at: now.toISOString(),
    };
  });

  const accord = theirs.length > 0 && amountDiff === 0 && commissionDiff === 0 && statusesAgree;
  if (accord) {
    for (const s of settlements) if (s.receiver_status !== "SETTLED") s.due_date = tomorrow(now);
  } else {
    const note = amountDiff || commissionDiff ? "Amount or commission differs from TAG's records" : "Settlement status differs from TAG's records";
    if (carrier) settlements.find((s) => s.id === String(carrier.id)).remarks = { short_desc: note };
  }
  return { order: { id: String(incoming.id), recon_accord: accord, settlements }, accord, differences: { amount: signed(amountDiff), commission: signed(commissionDiff), statusesAgree } };
}

/** TAG's own recon for an order it holds (when TAG starts one): what it expects, and what it has recorded as received */
function orderForRecon(order, receipts, now = new Date()) {
  const books = booksOf(order);
  const mine = receipts.length ? receipts : [{ settlementId: `S-${order.orderId}`, status: "PENDING", amount: null, refNo: null }];
  return {
    id: order.orderId,
    status: order.status === "CANCELLED" ? "CANCELLED" : "COMPLETED",
    // the schema and its examples carry the order's price in quote; the spec's field table (and buyer apps' checks) read amount: both are sent
    amount: money(books.paid),
    quote: { price: money(books.paid) },
    settlements: mine.map((receipt, index) => ({
      id: receipt.settlementId,
      counterparty_id: undefined,
      receiver_status: receipt.status,
      amount: money(receipt.amount === null || receipt.amount === undefined ? books.receivable : toPaise(receipt.amount)),
      commission: money(index === 0 ? books.commission : 0),
      withholding_amount: money(0), tcs: money(0), tds: money(0),
      ...(receipt.refNo ? { settlement_ref_no: receipt.refNo } : {}),
      ...(index === 0 && books.refunded ? { adjustment_amount: [{ ref_id: order.orderId, ref_type: "ORDER", currency: "INR", value: toRupees(books.refunded) }] } : {}),
      updated_at: now.toISOString(),
    })).map((s) => JSON.parse(JSON.stringify(s))),
  };
}

/** one order of the collector's on_recon, as TAG stores it: did they agree, when it settles, and the differences they reported */
function outcomeOf(incoming) {
  const diffs = {};
  for (const s of incoming.settlements || []) {
    for (const key of ["amount", "commision", "commission", "withholding_amount", "tcs", "tds", "delay_amount"]) {
      if (s[key]?.diff_value && Number(s[key].diff_value) !== 0) diffs[`${s.id}.${key}`] = s[key].diff_value;
    }
  }
  const due = (incoming.settlements || []).map((s) => s.due_date).filter(Boolean).sort()[0] || null;
  return { orderId: String(incoming.id), accord: incoming.recon_accord === true, dueDate: due, differences: diffs };
}

module.exports = { STATUSES, finderFee, booksOf, answerOrder, orderForRecon, outcomeOf };
