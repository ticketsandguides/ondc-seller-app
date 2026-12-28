/** The ONDC seller actions: check the request, record it, ACK, then reply to the buyer app's on_<action>. */
const express = require("express");
const { randomUUID } = require("crypto");
const { ack, nack, requireSignature, callbackUrl } = require("../ondc/protocol");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** the domain and version each action is spoken in: reconciliation (RSF) has its own, everything else is the seller's domain */
const RECON = { domain: "ONDC:NTS10", version: "2.1.0" };
const rulesFor = (action, config) => (action === "recon" || action === "on_recon" ? RECON : { domain: config.domain, version: "2.0.0" });

function contextProblem(context, action, config) {
  const rules = rulesFor(action, config);
  if (context.action !== action || context.domain !== rules.domain || context.version !== rules.version) return "Invalid context";
  if (!UUID.test(context.transaction_id) || !UUID.test(context.message_id)) return "transaction_id and message_id must be UUIDs";
  try {
    callbackUrl(context, action);
  } catch {
    return "Invalid bap_uri";
  }
  return null;
}

function actionRoutes(config, { actions, lookup, send, messages }) {
  const router = express.Router();
  const signed = requireSignature(lookup);

  const reply = async (context, action, handler, body) => {
    const answer = await handler(body);
    if (!answer) return;
    // a long answer comes in pages: the first answers the request, the rest are sent on their own, each with its own message id
    for (const [index, payload] of (Array.isArray(answer) ? answer : [answer]).entries()) {
      const pageContext = index ? { ...context, message_id: randomUUID() } : context;
      try {
        const sent = await send(config, pageContext, action, payload);
        await messages.recordOutgoing(pageContext, `on_${action}`, sent || payload);
        console.log(`on_${action} sent (transaction ${context.transaction_id})`);
      } catch (error) {
        await messages.recordOutgoing(pageContext, `on_${action}`, error.sent || payload, error.message);
        throw error;
      }
    }
  };

  for (const [action, handler] of Object.entries(actions)) {
    router.post(`/${action}`, signed, async (req, res) => {
      const context = req.body.context || {};
      const problem = contextProblem(context, action, config);
      const observe = (answer) => config.observer?.record(action, req.body, answer);
      if (problem) { const answer = nack("30000", problem); observe(answer); return res.status(400).json(answer); }
      if (!handler) { const answer = nack("31001", `${action} is not implemented yet`, "CORE-ERROR"); observe(answer); return res.json(answer); }
      try {
        // a request already received is acknowledged again and not processed twice
        if (!(await messages.recordIncoming(context, req.body))) return res.json(ack()); // a repeat: already shared once
      } catch (error) {
        console.error(`Could not record ${action}:`, error.message);
        return res.status(503).json(nack("31001", "Try again shortly", "CORE-ERROR"));
      }
      observe(ack());
      res.json(ack());
      reply(context, action, handler, req.body).catch((error) => console.error(`on_${action} failed (transaction ${context.transaction_id}):`, error.message));
    });
  }
  return router;
}

module.exports = { actionRoutes };
