/** IGM /issue_status: where does a complaint stand? Answered with the whole issue. */
const { toIssue } = require("../igm/issue");

const createIssueStatus = (config, { issues }) => async ({ context, message }) => {
  const issue = message?.issue_id ? await issues.findForBuyer(context, message.issue_id) : null;
  if (!issue) return { message: {}, error: { type: "DOMAIN-ERROR", code: "IGM005", message: "Specified network issue id does not exist" } };
  return { message: { issue: toIssue(issue, config) } };
};

module.exports = { createIssueStatus };
