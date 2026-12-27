const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
const { formHtml, readVisitor, submissionIdOf } = require("../src/forms/visitorForm");
const { formRoutes } = require("../src/http/formRoutes");

test("the form page has the same fields as TAG's own booking form, labelled by placeholder", () => {
  const html = formHtml();
  for (const label of ["Full Name", "Age", "Email", "Phone Number"]) assert.match(html, new RegExp(`placeholder="${label}"`));
  for (const name of ["name", "age", "gender", "email", "phone"]) assert.match(html, new RegExp(`name="${name}"`));
  assert.match(html, /<option value="Female">/);
  assert.match(html, /action="\/forms\/visitor-details"/);
});

test("answers are checked field by field", () => {
  assert.deepStrictEqual(readVisitor({ name: " Meera ", age: "34", gender: "Female", email: "Meera@Example.com", phone: "98765 43210" }).visitor,
    { name: "Meera", age: 34, gender: "Female", email: "meera@example.com", phone: "9876543210" });
  assert.deepStrictEqual(Object.keys(readVisitor({ name: "", age: "0", gender: "x", email: "no", phone: "123" }).errors).sort(), ["age", "email", "gender", "name", "phone"]);
});

test("the submission id is read only from a successful answer to our form", () => {
  const item = (form_response, id = "tag-visitor-details") => ({ xinput: { form: { id }, form_response } });
  assert.strictEqual(submissionIdOf([item({ status: "SUCCESS", submission_id: "abc" })]), "abc");
  assert.strictEqual(submissionIdOf([item({ status: "FAILED", submission_id: "abc" })]), null);
  assert.strictEqual(submissionIdOf([item({ status: "SUCCESS", submission_id: "abc" }, "someone-elses-form")]), null);
  assert.strictEqual(submissionIdOf(undefined), null);
});

test("the form page is served, and answers posted as a buyer app sends them (multipart) or as a browser would are saved", async (t) => {
  const saved = [];
  const app = express().use(formRoutes({}, { async save(formId, visitor) { saved.push([formId, visitor.name]); return `sub-${saved.length}`; } }));
  const server = app.listen(0); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/forms/visitor-details`;
  assert.match(await (await fetch(base)).text(), /<form/);

  const multipart = new FormData();
  for (const [k, v] of Object.entries({ transactionId: "t", formId: "tag-visitor-details", name: "Meera", age: "34", gender: "Female", email: "m@example.com", phone: "9876543210" })) multipart.append(k, v);
  const first = await fetch(base, { method: "POST", body: multipart });
  assert.deepStrictEqual([first.status, await first.json()], [200, { submission_id: "sub-1" }]);

  const second = await fetch(base, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "name=Ravi&age=40&gender=Male&email=r%40example.com&phone=9876500000" });
  assert.deepStrictEqual([second.status, (await second.json()).submission_id], [200, "sub-2"]);

  const bad = await fetch(base, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "name=&age=0" });
  assert.strictEqual(bad.status, 400);
  assert.deepStrictEqual(saved, [["tag-visitor-details", "Meera"], ["tag-visitor-details", "Ravi"]], "nothing is saved for wrong answers");
});
