/**
 * The visitor-details form: the same details TAG asks for when someone books an experience or an event on the website (name, age, gender,
 * e-mail and phone of the person booking). A buyer app shows it before it books (ONDC xinput) and posts the answers back.
 * Pure: no database, no network.
 */
const FORM_ID = "tag-visitor-details";
const FORM_PATH = "/forms/visitor-details";
const GENDERS = ["Male", "Female", "Other"];

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** the form page: the label of each field is its placeholder, which is what buyer apps read */
function formHtml(action = FORM_PATH) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Visitor details</title></head>
<body>
<form method="post" action="${escapeHtml(action)}" enctype="multipart/form-data">
  <input type="hidden" name="formId" value="${FORM_ID}">
  <input type="text" name="name" placeholder="Full Name" required>
  <input type="number" name="age" placeholder="Age" min="1" max="120" required>
  <select name="gender" required>
${GENDERS.map((g) => `    <option value="${g}">${g}</option>`).join("\n")}
  </select>
  <input type="email" name="email" placeholder="Email" required>
  <input type="tel" name="phone" placeholder="Phone Number" maxlength="10" required>
  <button type="submit">Submit</button>
</form>
</body></html>`;
}

/** the answers of one person, checked; `errors` names each field that is wrong */
function readVisitor(body = {}) {
  const errors = {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 200) errors.name = "Enter the full name.";
  const age = Number(body.age);
  if (!Number.isInteger(age) || age < 1 || age > 120) errors.age = "Enter an age between 1 and 120.";
  const gender = GENDERS.find((g) => g === body.gender);
  if (!gender) errors.gender = `Choose one of: ${GENDERS.join(", ")}.`;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) errors.email = "Enter a valid e-mail address.";
  const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";
  if (!/^\d{10}$/.test(phone)) errors.phone = "Enter a 10-digit phone number.";
  return Object.keys(errors).length ? { errors } : { visitor: { name, age, gender, email, phone } };
}

/** how an offered item asks for the form (ONDC xinput); the page is at the seller's own address */
const xinputFor = (baseUrl) => ({
  head: { descriptor: { name: "Visitor details" }, index: { min: 0, max: 0, cur: 0 }, headings: ["Visitor details"] },
  form: { id: FORM_ID, mime_type: "text/html", url: `${baseUrl}${FORM_PATH}`, resubmit: false, multiple_submissions: false },
  required: true,
});

/** the submission id a buyer app sends back with the form's answers, from the items of select or init */
function submissionIdOf(items) {
  for (const item of Array.isArray(items) ? items : []) {
    const response = item?.xinput?.form_response;
    if (response?.status === "SUCCESS" && typeof response.submission_id === "string" && item.xinput?.form?.id === FORM_ID) return response.submission_id;
  }
  return null;
}

module.exports = { FORM_ID, FORM_PATH, GENDERS, formHtml, readVisitor, xinputFor, submissionIdOf };
