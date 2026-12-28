/** IGM /on_issue: the buyer app's answer to a complaint that we raised. It is recorded; there is nothing to reply to. */
const { applyBuyerAppUpdate } = require("../igm/sellerIssue");

const createOnIssue = ({ issues }) => async ({ context, message }) => {
  const incoming = message?.issue;
  const issue = incoming?.id ? await issues.findForBuyer(context, incoming.id) : null;
  if (!issue || issue.raisedBy !== "SELLER") return null;
  await issues.save(applyBuyerAppUpdate(issue, incoming));
  return null;
};

module.exports = { createOnIssue };
