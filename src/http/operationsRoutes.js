/** TAG's staff API for complaints and settlements. Absent unless STAFF_API_KEY is set; every call needs it in x-staff-key. */
const express = require("express");
const crypto = require("node:crypto");

function sameKey(given, expected) {
  const a = Buffer.from(String(given || "")), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function operationsRoutes(config, operations) {
  const router = express.Router();
  if (!config.staffApiKey) return router;
  const staff = (req, res, next) => (sameKey(req.get("x-staff-key"), config.staffApiKey) ? next() : res.status(401).json({ error: "Staff key required" }));
  const answer = (res) => ({ status, error, ...rest }) => res.status(status).json(error ? { error, ...(rest.transactionId ? { transactionId: rest.transactionId } : {}) } : rest);
  const wrap = (work) => (req, res) => work(req, res).catch((error) => {
    console.error("Staff request failed:", error.message);
    res.status(500).json({ error: "Could not complete the request" });
  });

  router.use("/staff", staff);
  router.get("/staff/issues", wrap(async (req, res) => res.json({ issues: await operations.listIssues(req.query.status) })));
  router.get("/staff/issues/:id", wrap(async (req, res) => {
    const issue = await operations.getIssue(req.params.id);
    return issue ? res.json({ issue }) : res.status(404).json({ error: "No such issue" });
  }));
  router.post("/staff/issues/:id/request-info", wrap(async (req, res) => answer(res)(await operations.askForInformation(req.params.id, req.body?.items))));
  router.post("/staff/issues/:id/propose-resolutions", wrap(async (req, res) => answer(res)(await operations.proposeResolutions(req.params.id, req.body?.options))));
  router.post("/staff/issues/:id/resolve", wrap(async (req, res) => answer(res)(await operations.resolveIssue(req.params.id))));
  router.post("/staff/orders/:id/cancel", wrap(async (req, res) => answer(res)(await operations.cancelOrder(req.params.id, req.body?.reasonId))));
  router.post("/staff/orders/:id/raise-issue", wrap(async (req, res) => answer(res)(await operations.raiseIssue(req.params.id, req.body))));
  for (const step of ["provide-info", "accept-resolution", "reject-resolution", "escalate", "close"]) {
    router.post(`/staff/issues/:id/${step}`, wrap(async (req, res) => answer(res)(await operations.continueIssue(req.params.id, step, req.body || {}))));
  }
  router.post("/staff/settlement-receipts", wrap(async (req, res) => answer(res)(await operations.recordReceipt(req.body || {}))));
  router.post("/staff/orders/:id/recon", wrap(async (req, res) => answer(res)(await operations.startRecon(req.params.id))));
  router.post("/staff/catalog/push", wrap(async (req, res) => answer(res)(await operations.pushCatalog(String(req.body?.transactionId || ""), req.body?.page))));
  router.post("/staff/orders/:id/claim-entry", wrap(async (req, res) => answer(res)(await operations.claimEntry(req.params.id))));
  router.get("/staff/orders/:id/reconciliations", wrap(async (req, res) => res.json({ reconciliations: await operations.reconciliations(req.params.id) })));
  return router;
}

module.exports = { operationsRoutes };
