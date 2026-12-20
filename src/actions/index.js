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

function createActions(config, repositories, fetchListings) {
  const quoteFor = createQuoteFor(config, repositories.quotes, fetchListings);
  return {
    search: createSearch(config, fetchListings),
    select: createSelect(quoteFor),
    init: createInit(quoteFor),
    confirm: createConfirm(config, repositories, fetchListings),
    status: createStatus(repositories),
    cancel: createCancel(repositories),
    update: createUpdate(repositories),
    rating: createRating(repositories),
    support: createSupport(config),
  };
}

module.exports = { createActions };
