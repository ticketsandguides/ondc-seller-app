/**
 * A complaint that Tickets and Guides raises with a buyer app (ONDC IGM 2.0.0), and what the buyer app answers. All pure: the issue goes in, the changed issue comes out.
 * We are the complainant: we open it, give the information the buyer app asks for, accept or reject the resolution it proposes, escalate and close.
 */
const crypto = require("node:crypto");
const { ACTIONS, tagValue } = require("./issue");

const COMPLAINANT_ID = "NP1", PROVIDER_ACTOR_ID = "SELLER1";
const STATUSES = ["OPEN", "PROCESSING", "RESOLVED", "CLOSED"];
const text = (value, max) => (value === undefined || value === null ? null : String(value).slice(0, max));

const contactOf = (config) => ({ email: config.supportEmail, ...(config.supportPhone ? { phone: config.supportPhone } : {}) });
const actorsOf = (config) => {
  const info = { org: { name: `${config.subscriberId}::${config.domain}` }, person: { name: "Tickets and Guides Support" }, contact: contactOf(config) };
  return [{ id: PROVIDER_ACTOR_ID, type: "PROVIDER", info }, { id: COMPLAINANT_ID, type: "INTERFACING_NP", info }];
};

function addAction(issue, code, extra, now) {
  const action = { id: crypto.randomUUID(), code, actionBy: COMPLAINANT_ID, at: now.toISOString(), ...extra };
  return { ...issue, actions: [...issue.actions, action], lastActionId: action.id, updatedAt: now.toISOString() };
}

const open = (issue) => issue.status === "OPEN" || issue.status === "PROCESSING";
const refuse = (error) => ({ error });

/** we complain to the buyer app that placed this order */
function raise(order, { categoryCode, shortDesc, longDesc }, config, now = new Date()) {
  if (!text(categoryCode, 50) || !text(shortDesc, 500)) return refuse("A complaint needs a categoryCode and a shortDesc.");
  const issue = {
    issueId: crypto.randomUUID(), transactionId: order.transactionId, orderId: order.orderId, raisedBy: "SELLER", status: "OPEN", level: "ISSUE",
    categoryCode: text(categoryCode, 50), shortDesc: text(shortDesc, 500), longDesc: text(longDesc || shortDesc, 4000),
    complainantId: COMPLAINANT_ID, sourceId: PROVIDER_ACTOR_ID, expectedResponseTime: "PT2H", expectedResolutionTime: "P1D",
    actors: actorsOf(config), refs: [{ ref_id: order.orderId, ref_type: "ORDER" }, { ref_id: "TAG", ref_type: "PROVIDER" }],
    actions: [], resolutions: [], lastActionId: null, createdAt: now.toISOString(), updatedAt: now.toISOString(), buyerApp: order.buyerApp,
  };
  return { issue: addAction(issue, "OPEN", { shortDesc: "Complaint created" }, now) };
}

/** what the buyer app says about the complaint now: whatever is new in it is recorded */
function applyBuyerAppUpdate(issue, incoming) {
  const knownActions = new Set(issue.actions.map((a) => a.id)), knownResolutions = new Set(issue.resolutions.map((r) => r.id)), knownActors = new Set(issue.actors.map((a) => a.id));
  const actions = (incoming.actions || []).filter((a) => a?.id && !knownActions.has(String(a.id)) && ACTIONS.includes(a.descriptor?.code)).map((a) => ({
    id: String(a.id), code: a.descriptor.code, name: text(a.descriptor.name, 100), shortDesc: text(a.descriptor.short_desc, 500), refId: text(a.ref_id, 100), refType: text(a.ref_type, 50),
    actionBy: text(a.action_by, 100), at: a.updated_at || new Date().toISOString(), details: { media: a.descriptor.media, images: a.descriptor.images, tags: a.tags },
  }));
  const resolutions = (incoming.resolutions || []).filter((r) => r?.id && !knownResolutions.has(String(r.id))).map((r) => {
    const amount = Number(tagValue(r.tags, "RESOLUTION_DETAILS", "REFUND_AMOUNT"));
    return { id: String(r.id), code: text(r.descriptor?.code, 50), refId: text(r.ref_id, 100), shortDesc: text(r.descriptor?.short_desc, 500), proposedBy: text(r.proposed_by, 100),
      refundAmount: amount > 0 ? amount : null, at: r.updated_at || new Date().toISOString() };
  });
  const actors = (incoming.actors || []).filter((a) => a?.id && !knownActors.has(a.id)).slice(0, 20);
  return {
    ...issue,
    status: STATUSES.includes(incoming.status) ? incoming.status : issue.status,
    level: incoming.level === "GRIEVANCE" ? "GRIEVANCE" : issue.level,
    actors: [...issue.actors, ...actors], actions: [...issue.actions, ...actions], resolutions: [...issue.resolutions, ...resolutions],
    lastActionId: text(incoming.last_action_id, 100) || issue.lastActionId, updatedAt: new Date().toISOString(),
  };
}

/** the information the buyer app asked for last */
function provideInfo(issue, { shortDesc, images } = {}, now = new Date()) {
  if (!open(issue)) return refuse("This issue is already closed.");
  const asked = [...issue.actions].reverse().find((a) => a.code === "INFO_REQUESTED");
  if (!asked || issue.actions.some((a) => a.code === "INFO_PROVIDED" && a.refId === asked.id)) return refuse("The buyer app has not asked for information.");
  if (!text(shortDesc, 500)) return refuse("Say what information is given (shortDesc).");
  return { issue: addAction(issue, "INFO_PROVIDED", { refId: asked.id, shortDesc: text(shortDesc, 500), ...(Array.isArray(images) && images.length ? { details: { images } } : {}) }, now) };
}

const proposed = (issue) => issue.resolutions.filter((r) => r.code !== "PARENT" && r.proposedBy !== COMPLAINANT_ID);

/** answer the resolution the buyer app proposed: the one named, else the latest */
function answerResolution(issue, code, shortDesc, resolutionId, now = new Date()) {
  if (!open(issue)) return refuse("This issue is already closed.");
  const offered = resolutionId ? proposed(issue).find((r) => r.id === resolutionId) : proposed(issue).at(-1);
  if (!offered) return refuse("The buyer app has not proposed a resolution.");
  return { issue: addAction({ ...issue, status: "PROCESSING" }, code, { refId: offered.id, refType: "RESOLUTIONS", shortDesc }, now) };
}
const acceptResolution = (issue, resolutionId, now) => answerResolution(issue, "RESOLUTION_ACCEPTED", "Resolution is accepted", resolutionId, now);
const rejectResolution = (issue, resolutionId, now) => answerResolution(issue, "RESOLUTION_REJECTED", "Resolution is rejected", resolutionId, now);

function escalate(issue, now = new Date()) {
  if (!open(issue)) return refuse("This issue is already closed.");
  return { issue: addAction({ ...issue, level: "GRIEVANCE", status: "PROCESSING" }, "ESCALATED", { shortDesc: "Escalating the complaint" }, now) };
}

/** the complaint is closed once the buyer app has resolved it */
function close(issue, now = new Date()) {
  if (issue.status !== "RESOLVED") return refuse("Only a resolved complaint can be closed.");
  return { issue: addAction({ ...issue, status: "CLOSED" }, "CLOSED", { shortDesc: "Closing the complaint" }, now) };
}

module.exports = { raise, applyBuyerAppUpdate, provideInfo, acceptResolution, rejectResolution, escalate, close, COMPLAINANT_ID };
