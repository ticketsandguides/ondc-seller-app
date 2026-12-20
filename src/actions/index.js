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

function createActions(config, repositories, { tag, fetchListings }) {
  const quoteFor = createQuoteFor(repositories.quotes, tag);
  return {
    search: createSearch(config, tag, fetchListings),
    select: createSelect(quoteFor),
    init: createInit(quoteFor),
    confirm: createConfirm(config, repositories, tag),
    status: createStatus(repositories),
    cancel: createCancel(repositories, tag),
    update: createUpdate(repositories, tag),
    rating: createRating(repositories),
    support: createSupport(config),
    track: null, // an entry pass has nothing to track: answered with a NACK
  };
}

module.exports = { createActions };
