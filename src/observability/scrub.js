/** Removes buyers' personal details from an ONDC message before it is shared with ONDC's network observability. City and pincode stay. */
const MASK = "XXXX";
const CONTACT_KEYS = new Set(["phone", "mobile", "email", "contact_phone", "contact_email"]);
const PERSON_KEYS = new Set(["person", "customer", "billing", "complainant_info", "agent"]);
const KEEP_IN_ADDRESS = new Set(["city", "area_code", "state", "country"]);

function maskAddress(address) {
  if (!address || typeof address !== "object") return MASK;
  const out = {};
  for (const [key, value] of Object.entries(address)) {
    if (KEEP_IN_ADDRESS.has(key)) out[key] = value && typeof value === "object" && "name" in value ? { ...value } : value;
    else out[key] = MASK;
  }
  return out;
}

function walk(value, insidePerson) {
  if (Array.isArray(value)) return value.map((item) => walk(item, insidePerson));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (CONTACT_KEYS.has(key) || (key === "contact" && typeof item !== "object")) out[key] = MASK;
    else if (key === "contact" && item && typeof item === "object") out[key] = walk({ ...item }, true);
    else if (key === "address" && insidePerson) out[key] = maskAddress(item);
    else if (key === "name" && insidePerson && typeof item === "string") out[key] = MASK;
    else if (key === "gps" && insidePerson) out[key] = MASK;
    else out[key] = walk(item, insidePerson || PERSON_KEYS.has(key));
  }
  return out;
}

const scrub = (payload) => walk(JSON.parse(JSON.stringify(payload)), false);

module.exports = { scrub, MASK };
