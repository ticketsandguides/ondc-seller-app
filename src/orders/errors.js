/** ONDC TRV14 error codes (api/components/error_codes). 31002 is the network's generic "order could not be confirmed". */
const ERRORS = {
  unavailable: { code: "93202", message: "Selected experience is not available" },
  quantity: { code: "93203", message: "Choose between 1 and 10 tickets of each type, without repeating one" },
  oneListing: { code: "93202", message: "Tickets for one experience or event can be booked in one order" },
  buyerNotApproved: { code: "31002", message: "Orders from this buyer app are not accepted yet" },
  date: { code: "93204", message: "The experience cannot be booked for that date" },
  cancellationClosed: { code: "93206", message: "The time for cancelling this order has passed" },
  cancellationNotAllowed: { code: "93207", message: "This order cannot be cancelled that way" },
  unknownOrder: { code: "93208", message: "Invalid order id" },
  billing: { code: "31002", message: "A billing name and an e-mail address or phone number are required" },
  quoteExpired: { code: "31002", message: "The quote has expired or does not match the order. Please select again" },
  payment: { code: "31002", message: "The payment does not match the quoted amount" },
  form: { code: "30004", message: "The visitor details were not submitted, or their submission id is not valid" },
  rating: { code: "31002", message: "A rating must be a number from 1 to 5" },
};

const refuse = (kind) => ({ error: { type: "DOMAIN-ERROR", ...ERRORS[kind] } });

module.exports = { ERRORS, refuse };
