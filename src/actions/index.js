/**
 * The business logic of each ONDC action. A handler receives the whole request ({ context, message }) and returns what goes into the
 * on_<action> reply, for example { message: { catalog } }. While an action is null the app answers NACK "not implemented", so nothing
 * half-built is ever promised to a buyer.
 *
 * Build in this order: search, select, init, confirm, status, cancel, then update, rating and support.
 */
module.exports = {
  search: null,
  select: null,
  init: null,
  confirm: null,
  status: null,
  cancel: null,
  update: null,
  rating: null,
  support: null,
};
