/**
 * One handler per ONDC action. A handler receives the whole request ({ context, message }) and returns what goes into the on_<action>
 * reply, or null to send no reply. While an action is null the app answers NACK "not implemented", so nothing half-built is ever
 * promised to a buyer.
 *
 * Build in this order: search (done), select (done), init, confirm, status, cancel, then update, rating and support.
 */
const { createSearch } = require("./search");
const { createSelect } = require("./select");

const createActions = (config, { quotes }) => ({
  search: createSearch(config),
  select: createSelect(config, quotes),
  init: null,
  confirm: null,
  status: null,
  cancel: null,
  update: null,
  rating: null,
  support: null,
});

module.exports = { createActions };
