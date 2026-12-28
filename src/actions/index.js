/**
 * One handler per ONDC action. A handler receives the whole request ({ context, message }) and returns what goes into the on_<action>
 * reply, or null to send no reply. The request is already signed by context.bap_id.
 */
const { createSearch } = require("./search");
const { createQuoteFor, createSelect } = require("./select");
const { createInit } = require("./init");
const { createConfirm } = require("./confirm");
const { createStatus } = require("./status");
const { createCancel } = require("./cancel");
const { createUpdate } = require("./update");
const { createRating } = require("./rating");
const { createSupport } = require("./support");
const { createIssue } = require("./issue");
const { createIssueStatus } = require("./issueStatus");
const { createOnIssue } = require("./onIssue");
const { createRecon, createOnRecon } = require("./recon");
const { createMessages } = require("../orders/orderMessage");

function createActions(config, repositories, { tag, fetchListings }) {
  const quoteFor = createQuoteFor(repositories.quotes, tag, repositories.forms);
  const messages = createMessages(config);
  return {
    search: createSearch(config, tag, fetchListings),
    select: createSelect(quoteFor, messages),
    init: createInit(config, quoteFor, messages),
    confirm: createConfirm(config, repositories, tag, messages),
    status: createStatus(config, repositories, messages),
    cancel: createCancel(repositories, tag, messages),
    update: createUpdate(repositories, tag, messages),
    rating: createRating(repositories),
    support: createSupport(config),
    issue: createIssue(config, repositories),
    issue_status: createIssueStatus(config, repositories),
    on_issue: createOnIssue(repositories),
    recon: createRecon(config, repositories),
    on_recon: createOnRecon(repositories),
    track: null, // an entry pass has nothing to track: answered with a NACK
  };
}

module.exports = { createActions };
