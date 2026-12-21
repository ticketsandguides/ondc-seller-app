/**
 * A fulfillment is a visit to one listing; when the listing has start times, one for each of them: F12 or F12-0900 (9:00 India time).
 */
const fulfillmentId = (listingId, clock) => `F${listingId}${clock ? `-${clock.replace(":", "")}` : ""}`;

/** the start time ("HH:MM") a fulfillment id names, or null when it names none */
function clockOfFulfillment(id) {
  const match = /^F\d+-(\d{2})(\d{2})$/.exec(String(id || ""));
  return match ? `${match[1]}:${match[2]}` : null;
}

module.exports = { fulfillmentId, clockOfFulfillment };
