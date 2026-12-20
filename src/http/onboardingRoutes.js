/** What the ONDC registry calls to verify this seller. */
const express = require("express");
const { answerChallenge, signRequestId } = require("../ondc/crypto");

function onboardingRoutes(config) {
  const router = express.Router();
  router.get("/ondc-site-verification.html", (req, res) => {
    if (!config.requestId) return res.sendStatus(404);
    res.type("html").send(`<html><head><meta name="ondc-site-verification" content="${signRequestId(config)}" /></head><body>ONDC Site Verification Page</body></html>`);
  });
  router.post("/on_subscribe", (req, res) => {
    const challenge = req.body?.challenge;
    if (typeof challenge !== "string") return res.status(400).json({ error: "challenge is required" });
    try {
      res.json({ answer: answerChallenge(challenge, config.encryptionPrivateKey, config.ondcPublicKey) });
    } catch (error) {
      console.error("on_subscribe failed:", error.message);
      res.status(400).json({ error: "challenge could not be answered" });
    }
  });
  return router;
}

module.exports = { onboardingRoutes };
