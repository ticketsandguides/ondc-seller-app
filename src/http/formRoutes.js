const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const { FORM_ID, FORM_PATH, formHtml, readVisitor } = require("../forms/visitorForm");

/**
 * The visitor-details form buyer apps show before they book (ONDC xinput). It is public, like every ONDC form: GET gives the page,
 * POST takes the answers (multipart, as buyer apps send them, or a plain form) and returns { submission_id }.
 */
function formRoutes(config, forms) {
  const router = express.Router();
  const body = multer({ storage: multer.memoryStorage(), limits: { files: 0, fields: 20, fieldSize: 2000 } }).none();
  const limit = rateLimit({ windowMs: 60000, limit: config.formSubmissionsPerMinute || 30, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Too many attempts. Try again shortly." } });

  router.get(FORM_PATH, (req, res) => res.type("html").send(formHtml(`${config.subscriberUrl || ""}${FORM_PATH}`)));

  router.post(FORM_PATH, limit, express.urlencoded({ extended: false, limit: "20kb" }), (req, res, next) => (req.is("multipart/form-data") ? body(req, res, next) : next()), async (req, res) => {
    const { visitor, errors } = readVisitor(req.body);
    if (errors) return res.status(400).json({ error: "Some details are not right.", errors });
    try {
      res.json({ submission_id: await forms.save(FORM_ID, visitor) });
    } catch (error) {
      console.error("Could not save the visitor form:", error.message);
      res.status(500).json({ error: "Could not save the details. Try again shortly." });
    }
  });
  return router;
}

module.exports = { formRoutes };
