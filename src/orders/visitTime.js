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

/** the moment a start time ("HH:MM", India) on an IST day is, in UTC */
const atClock = (day, clock) => utc(day, `${clock}:00`);

/** "HH:MM" of a start time the curator wrote ("9:00 AM", "14:30", "2 PM" is not accepted: TAG keeps AM/PM times), or null when it cannot be read */
function clockOf(slot) {
  const text = String(slot || "").trim();
  const twelve = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(text);
  if (twelve) {
    const hour = (Number(twelve[1]) % 12) + (twelve[3].toUpperCase() === "PM" ? 12 : 0);
    return Number(twelve[1]) >= 1 && Number(twelve[1]) <= 12 && Number(twelve[2]) < 60 ? `${String(hour).padStart(2, "0")}:${twelve[2]}` : null;
  }
  const twentyFour = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  return twentyFour ? `${twentyFour[1].padStart(2, "0")}:${twentyFour[2]}` : null;
}

/** the IST "HH:MM" of a timestamp the buyer app sent, or "" when it is not a time */
function istClock(timestamp) {
  const date = asDate(timestamp);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** the IST day n days after another */
function addDays(day, n) {
  const date = new Date(`${day}T12:00:00${IST}`);
  date.setUTCDate(date.getUTCDate() + n);
  return istDay(date.toISOString());
}

/** a start time as the curator may write it: "9:00 AM" or with its end, "9:00 AM - 1:00 PM"; returns { start, end } as "HH:MM" (end null when not given) */
function slotWindow(slot) {
  const [from, to] = String(slot || "").split(/\s*(?:-|–|—|\bto\b)\s*/i);
  const start = clockOf(from);
  return start ? { start, end: clockOf(to) } : null;
}

/** how long a visit lasts, in minutes, from the curator's text ("2 hours", "1.5 hrs", "90 minutes", "2h 30m"); null when it cannot be read */
function durationMinutes(text) {
  const value = String(text || "").toLowerCase();
  const hours = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/.exec(value);
  const minutes = /(\d+)\s*(?:minutes?|mins?|m)\b/.exec(value);
  if (!hours && !minutes) return null;
  const total = Math.round((hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0));
  return total > 0 && total < 24 * 60 ? total : null;
}

module.exports = { istDay, istClock, clockOf, atClock, addDays, slotWindow, durationMinutes, startOfDay, endOfDay };
