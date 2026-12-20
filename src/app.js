const express = require("express");
const { answerChallenge, signRequestId } = require("./ondc/crypto");
const { createLookup } = require("./ondc/registry");
const { ack, nack, requireSignature, callbackUrl, sendCallback } = require("./ondc/protocol");

function createApp(config, { actions = require("./actions").createActions(config), lookup = createLookup(config), send = sendCallback } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb", verify: (req, res, buffer) => { req.rawBody = buffer.toString("utf8"); } }));

  app.get("/health", (req, res) => res.json({ ok: true }));

  // --- onboarding with the ONDC registry
  app.get("/ondc-site-verification.html", (req, res) => {
    if (!config.requestId) return res.sendStatus(404);
    res.type("html").send(`<html><head><meta name="ondc-site-verification" content="${signRequestId(config)}" /></head><body>ONDC Site Verification Page</body></html>`);
  });
  app.post("/on_subscribe", (req, res) => {
    const challenge = req.body?.challenge;
    if (typeof challenge !== "string") return res.status(400).json({ error: "challenge is required" });
    try {
      res.json({ answer: answerChallenge(challenge, config.encryptionPrivateKey, config.ondcPublicKey) });
    } catch (error) {
      console.error("on_subscribe failed:", error.message);
      res.status(400).json({ error: "challenge could not be answered" });
    }
  });

  // --- the ONDC seller actions: check, ACK, then reply to the buyer app's on_<action>
  const signed = requireSignature(lookup);
  for (const [action, handler] of Object.entries(actions)) {
    app.post(`/${action}`, signed, (req, res) => {
      const context = req.body.context || {};
      if (context.action !== action || context.domain !== config.domain || context.version !== "2.0.0" || !context.transaction_id || !context.message_id) {
        return res.status(400).json(nack("30000", "Invalid context"));
      }
      try {
        callbackUrl(context, action);
      } catch {
        return res.status(400).json(nack("30000", "Invalid bap_uri"));
      }
      if (!handler) return res.json(nack("31001", `${action} is not implemented yet`, "CORE-ERROR"));
      res.json(ack());
      Promise.resolve()
        .then(() => handler(req.body))
        .then((payload) => payload && send(config, context, action, payload).then(() => console.log(`on_${action} sent (transaction ${context.transaction_id})`)))
        .catch((error) => console.error(`on_${action} failed (transaction ${context.transaction_id}):`, error.message));
    });
  }

  app.use((error, req, res, next) => res.status(400).json(nack("30000", "Malformed request", "JSON-SCHEMA-ERROR")));
  return app;
}

module.exports = { createApp };
