const express = require("express");
const { createLookup } = require("../ondc/registry");
const { nack, sendCallback } = require("../ondc/protocol");
const { onboardingRoutes } = require("./onboardingRoutes");
const { actionRoutes } = require("./actionRoutes");

/** everything the app talks to is passed in, so tests run without a network or a database */
function createApp(config, { actions, messages, lookup = createLookup(config), send = sendCallback }) {
  const app = express();
  app.disable("x-powered-by");
  // a buyer app that joins an address ending in "/" with "/select" must still reach the route
  app.use((req, res, next) => {
    req.url = req.url.replace(/^\/{2,}/, "/");
    next();
  });
  app.use(express.json({ limit: "1mb", verify: (req, res, buffer) => { req.rawBody = buffer.toString("utf8"); } }));

  app.get("/health", (req, res) => res.json({ ok: true }));
  app.use(onboardingRoutes(config));
  app.use(actionRoutes(config, { actions, lookup, send, messages }));
  app.use((error, req, res, next) => res.status(400).json(nack("30000", "Malformed request", "JSON-SCHEMA-ERROR")));
  return app;
}

module.exports = { createApp };
