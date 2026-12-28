/** IGM /issue: a buyer app raises a complaint about an order, or adds to one it raised. We reply with on_issue carrying the whole issue. */
const { problemWith, orderIdOf, openIssue, applyBuyerActions, toIssue } = require("../igm/issue");

/** IGM errors are only a code and a message; there is no issue to send back */
const failure = (incoming, code, message) => ({ error: { code, message } });

const createIssue = (config, { orders, issues }) => async ({ context, message }) => {
  const incoming = message?.issue;
  const problem = problemWith(incoming);
  if (problem) return failure(incoming, problem.code, problem.message);

  const existing = await issues.findForBuyer(context, incoming.id);
  if (existing) {
    const { issue, changed } = applyBuyerActions(existing, incoming, config);
    if (changed) await issues.save(issue);
    return { message: { issue: toIssue(issue, config) } };
  }
  if (await issues.findById(incoming.id)) return failure(incoming, "IGM001", "This issue id is already in use");
  const order = await orders.findById(context, orderIdOf(incoming));
  if (!order) return failure(incoming, "IGM002", "order_id does not exist/ mismatched");
  const issue = openIssue(context, incoming, config);
  await issues.save(issue);
  return { message: { issue: toIssue(issue, config) } };
};

module.exports = { createIssue };
