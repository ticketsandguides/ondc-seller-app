/**
 * What TAG's own staff do about complaints and settlements: ask the buyer for information, propose and carry out a resolution, record money received,
 * start a reconciliation. Each change is saved first and then sent to the buyer app; a message that could not be sent is reported, never lost,
 * because the saved issue is what the buyer app reads with issue_status.
 */
const crypto = require("node:crypto");
const { requestInfo, proposeResolutions, resolve, toIssue } = require("../igm/issue");
const sellerIssue = require("../igm/sellerIssue");
const { orderForRecon, STATUSES } = require("../rsf/reconciliation");
const { toPaise, toRupees } = require("../orders/money");
const { planProviderCancellation } = require("../orders/cancellation");
const { authorizationFor } = require("../orders/entryTicket");

const SETTLEMENT_DOMAIN = "ONDC:NTS10";

function createOperations(config, { issues, orders, settlements, messages, send, sendRequest, tag, orderMessage, search }) {
  /** a message of ours inside a conversation the buyer app started: a new message id, the buyer app's own address */
  const contextOf = (buyerApp, transactionId, domain, version, ttl) => ({
    domain, location: { country: { code: config.country }, city: { code: buyerApp.city || "*" } },
    version, bap_id: buyerApp.id, bap_uri: buyerApp.uri, transaction_id: transactionId, message_id: crypto.randomUUID(), ttl,
  });

  /** a complaint the buyer app raised is answered with on_issue; one we raised is sent to the buyer app as an issue */
  async function tell(issue) {
    const context = contextOf(issue.buyerApp, issue.transactionId, config.domain, "2.0.0", "PT30S");
    const payload = { message: { issue: toIssue(issue, config) } };
    const [deliver, action] = issue.raisedBy === "SELLER" ? [sendRequest, "issue"] : [send, "on_issue"];
    try {
      const sent = await deliver(config, context, "issue", payload);
      await messages.recordOutgoing(context, action, sent || payload);
      return { sent: true };
    } catch (error) {
      await messages.recordOutgoing(context, action, error.sent || payload, error.message);
      return { sent: false, sendError: error.message };
    }
  }

  const change = async (issueId, make) => {
    const issue = await issues.findById(issueId);
    if (!issue) return { status: 404, error: "No such issue" };
    const made = await make(issue);
    if (made.error) return { status: 400, error: made.error };
    await issues.save(made.issue);
    return { status: 200, issue: made.issue, ...(await tell(made.issue)) };
  };

  return {
    listIssues: (status) => issues.list({ status }),
    getIssue: (issueId) => issues.findById(issueId),

    askForInformation: (issueId, items) => change(issueId, (issue) => requestInfo(issue, items, config)),

    proposeResolutions: (issueId, options) => change(issueId, async (issue) => {
      const order = await orders.findAnywhere(issue.orderId);
      const refunded = (order?.cancellations || []).reduce((total, c) => total + toPaise(c.refundAmount), 0);
      return proposeResolutions(issue, options, config, toRupees(Math.max(toPaise(order?.paidAmount) - refunded, 0)));
    }),

    resolveIssue: (issueId) => change(issueId, (issue) => resolve(issue, config)),

    /** TAG complains to the buyer app that placed an order */
    async raiseIssue(orderId, details) {
      const order = await orders.findAnywhere(orderId);
      if (!order) return { status: 404, error: "No such order" };
      const made = sellerIssue.raise(order, details || {}, config);
      if (made.error) return { status: 400, error: made.error };
      await issues.save(made.issue);
      return { status: 200, issue: made.issue, ...(await tell(made.issue)) };
    },

    /** what TAG does next in a complaint it raised: provide-info, accept, reject, escalate, close */
    continueIssue: (issueId, step, body = {}) => change(issueId, (issue) => {
      if (issue.raisedBy !== "SELLER") return { error: "This complaint was raised by the buyer app." };
      const steps = {
        "provide-info": () => sellerIssue.provideInfo(issue, body),
        "accept-resolution": () => sellerIssue.acceptResolution(issue, body.resolutionId),
        "reject-resolution": () => sellerIssue.rejectResolution(issue, body.resolutionId),
        escalate: () => sellerIssue.escalate(issue),
        close: () => sellerIssue.close(issue),
      };
      return steps[step]();
    }),

    async recordReceipt({ settlementId, orderId, status, amount, refNo }) {
      if (!settlementId || !orderId) return { status: 400, error: "settlementId and orderId are required" };
      if (!STATUSES.includes(status)) return { status: 400, error: `status must be one of ${STATUSES.join(", ")}` };
      if (amount !== undefined && amount !== null && !(Number(amount) >= 0)) return { status: 400, error: "amount must be a number, 0 or more" };
      if (!(await orders.findAnywhere(orderId))) return { status: 404, error: "No such order" };
      try {
        await settlements.saveReceipt({ settlementId, orderId, status, amount: amount === undefined ? null : amount, refNo });
      } catch (error) {
        return { status: 409, error: error.message };
      }
      return { status: 200 };
    },

    /** TAG asks the buyer app that collected the money to reconcile an order */
    async startRecon(orderId) {
      const order = await orders.findAnywhere(orderId);
      if (!order) return { status: 404, error: "No such order" };
      const receipts = await settlements.receiptsForOrder(order.orderId);
      const context = contextOf(order.buyerApp, crypto.randomUUID(), SETTLEMENT_DOMAIN, "2.1.0", "P1D");
      await messages.startTransaction(context);
      const payload = { message: { orders: [orderForRecon(order, receipts)] } };
      try {
        const sent = await sendRequest(config, context, "recon", payload);
        await messages.recordOutgoing(context, "recon", sent || payload);
        return { status: 200, transactionId: context.transaction_id, messageId: context.message_id };
      } catch (error) {
        await messages.recordOutgoing(context, "recon", error.sent || payload, error.message);
        return { status: 502, transactionId: context.transaction_id, error: `The buyer app could not be reached: ${error.message}` };
      }
    },

    /** the gate scanned the entry ticket: the order is completed, and the buyer app is told with an unsolicited on_status */
    async claimEntry(orderId) {
      const found = await orders.findAnywhere(orderId);
      if (!found) return { status: 404, error: "No such order" };
      if (found.status === "COMPLETED") return { status: 200 };
      if (!(await orders.markCompleted(found.orderId))) return { status: 400, error: `An order that is ${found.status} cannot be claimed` };
      const order = await orders.findAnywhere(orderId);
      const context = contextOf(order.buyerApp, order.transactionId, config.domain, "2.0.0", "PT30S");
      const payload = { message: orderMessage(order, { authorization: await authorizationFor(order) }) };
      try {
        const sent = await send(config, context, "status", payload);
        await messages.recordOutgoing(context, "on_status", sent || payload);
        return { status: 200, sent: true };
      } catch (error) {
        await messages.recordOutgoing(context, "on_status", error.sent || payload, error.message);
        return { status: 200, sent: false, sendError: error.message };
      }
    },

    /**
     * A buyer app that registered for incremental pulls (the INCREMENTAL_PULL tag of its search) is sent an unsolicited on_search with the
     * catalogue as it is now: one page of it, the last unless `page` (1, 2, ...) says which. It carries the pagination id the first answer had.
     */
    async pushCatalog(transactionId, page) {
      const found = await messages.findIncoming(transactionId, "search");
      if (!found) return { status: 404, error: "No such search" };
      const registered = (found.message?.intent?.tags || []).some((t) => t.descriptor?.code === "INCREMENTAL_PULL" && t.list?.some((e) => e.descriptor?.code === "REGISTER" && String(e.value) === "true"));
      if (!registered) return { status: 400, error: "The buyer app did not register for incremental pulls with this search" };
      const answer = await search(found);
      if (!answer) return { status: 404, error: "Nothing is on offer for that search now" };
      const pages = Array.isArray(answer) ? answer.slice(1) : [answer];
      const chosen = page ? pages[Number(page) - 1] : pages[pages.length - 1];
      if (!chosen) return { status: 400, error: `The catalogue has ${pages.length} page(s)` };
      const context = contextOf({ id: found.context.bap_id, uri: found.context.bap_uri, city: found.context.location?.city?.code }, transactionId, found.context.domain, found.context.version, "PT30S");
      try {
        const sent = await send(config, context, "search", chosen);
        await messages.recordOutgoing(context, "on_search", sent || chosen);
        return { status: 200, sent: true };
      } catch (error) {
        await messages.recordOutgoing(context, "on_search", error.sent || chosen, error.message);
        return { status: 200, sent: false, sendError: error.message };
      }
    },

    /** TAG cancels a whole order itself (a closed venue, say): refunded in full, and the buyer app is told with an unsolicited on_cancel */
    async cancelOrder(orderId, reasonId) {
      if (!/^\d{3}$/.test(String(reasonId || ""))) return { status: 400, error: "reasonId is required: the ONDC cancellation reason id, such as 011" };
      const found = await orders.findAnywhere(orderId);
      if (!found) return { status: 404, error: "No such order" };
      let plan;
      const { order } = await orders.changeOrder({ bap_id: found.buyerApp.id }, found.orderId, reasonId, async (current) => {
        plan = planProviderCancellation(current);
        if (plan.error) return null;
        // TAG's booking is released while the order is locked: the order changes only if the booking did
        if (!(await tag.reduce(current.orderId, 0)).ok) { plan = { error: { message: "TAG could not release the tickets" } }; return null; }
        return plan;
      });
      if (plan.error) return { status: 400, error: plan.error.message };
      const context = contextOf(order.buyerApp, order.transactionId, config.domain, "2.0.0", "PT30S");
      const payload = { message: orderMessage(order, { authorization: await authorizationFor(order), reasonId, cancelledBy: "PROVIDER" }) };
      try {
        const sent = await send(config, context, "cancel", payload);
        await messages.recordOutgoing(context, "on_cancel", sent || payload);
        return { status: 200, refundAmount: plan.cancellation.refundAmount, sent: true };
      } catch (error) {
        await messages.recordOutgoing(context, "on_cancel", error.sent || payload, error.message);
        return { status: 200, refundAmount: plan.cancellation.refundAmount, sent: false, sendError: error.message };
      }
    },

    reconciliations: (orderId) => settlements.reconciliationsForOrder(orderId),
  };
}

module.exports = { createOperations };
