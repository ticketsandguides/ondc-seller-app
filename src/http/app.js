const express = require("express");
const rateLimit = require("express-rate-limit");
const { createLookup } = require("../ondc/registry");
const { nack, sendCallback, sendRequest } = require("../ondc/protocol");
const { onboardingRoutes } = require("./onboardingRoutes");
const { actionRoutes } = require("./actionRoutes");
const { operationsRoutes } = require("./operationsRoutes");
const { formRoutes } = require("./formRoutes");
const { createOperations } = require("../operations/service");

/** everything the app talks to is passed in, so tests run without a network or a database */
function createApp(config, { actions, messages, lookup = createLookup(config), send = sendCallback, operations, forms }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback"); // nginx on this machine passes on the caller's address
  // a buyer app that joins an address ending in "/" with "/select" must still reach the route
  app.use((req, res, next) => {
    req.url = req.url.replace(/^\/{2,}/, "/");
    next();
  });
  app.get("/health", (req, res) => res.json({ ok: true }));
  app.use(rateLimit({
    windowMs: 60000,
    limit: config.requestsPerMinute || 1200,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: nack("31001", "Too many requests. Try again shortly", "CORE-ERROR"),
  }));
  app.use(express.json({ limit: "1mb", verify: (req, res, buffer) => { req.rawBody = buffer.toString("utf8"); } }));

  if (forms) app.use(formRoutes(config, forms));
  app.use(onboardingRoutes(config));
  if (operations) app.use(operationsRoutes(config, operations));
  app.use(actionRoutes(config, { actions, lookup, send, messages }));
  app.use((error, req, res, next) => res.status(400).json(nack("30000", "Malformed request", "JSON-SCHEMA-ERROR")));
  return app;
}

module.exports = { createApp };
