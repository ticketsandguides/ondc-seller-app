const text = (value) => (typeof value === "string" && value.trim() && value.length <= 200 ? value.trim() : undefined);

/** a name plus a way to reach the buyer, or null */
function billingOf(billing) {
  const name = text(billing?.name), email = text(billing?.email), phone = text(billing?.phone);
  if (!name || (!email && !phone)) return null;
  return { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
}

module.exports = { billingOf };
