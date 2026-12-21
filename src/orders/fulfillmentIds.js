/**
 * A fulfillment is the visit to one listing on one day: F12-20261224, or with the listing's start time, F12-0900-20261224
 * (9:00 India time). The buyer picks the day and the start time by picking the fulfillment.
 */
const fulfillmentId = (listingId, clock, day) => `F${listingId}${clock ? `-${clock.replace(":", "")}` : ""}${day ? `-${day.replace(/-/g, "")}` : ""}`;

/** what a fulfillment id names: { clock: "HH:MM" | null, day: "YYYY-MM-DD" | null }; null when it is not one of ours */
function readFulfillmentId(id) {
  const match = /^F\d+(?:-(\d{2})(\d{2}))?(?:-(\d{4})(\d{2})(\d{2}))?$/.exec(String(id || ""));
  if (!match) return null;
  return { clock: match[1] ? `${match[1]}:${match[2]}` : null, day: match[3] ? `${match[3]}-${match[4]}-${match[5]}` : null };
}

module.exports = { fulfillmentId, readFulfillmentId };
