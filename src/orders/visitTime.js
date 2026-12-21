/** A visit is a day in India. ONDC carries times in UTC ("...Z"); these convert between that and the IST day a buyer or TAG means. */
const IST = "+05:30";

const asDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? new Date(`${value}T00:00:00${IST}`) : new Date(value));

/** the IST day (YYYY-MM-DD) of a timestamp the buyer app sent, or "" when it is not a time */
function istDay(timestamp) {
  const date = asDate(timestamp);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

const utc = (day, time) => new Date(`${day}T${time}${IST}`).toISOString();
/** the first and the last moment of an IST day, in UTC */
const startOfDay = (day) => utc(day, "00:00:00");
const endOfDay = (day) => utc(day, "23:59:59");

module.exports = { istDay, startOfDay, endOfDay };
