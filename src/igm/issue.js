/**
 * An issue or grievance (ONDC IGM 2.0.0) as the seller keeps it, and the changes made to it. All pure: the issue goes in, the changed issue comes out.
 * A buyer app raises it and answers our requests; we acknowledge, ask for information, propose a resolution and resolve it.
 */
const ACTIONS = ["OPEN", "PROCESSING", "CLOSED", "CASCADED", "INFO_REQUESTED", "INFO_PROCESSING", "INFO_PROVIDED", "INFO_NOT_AVAILABLE", "RESOLUTION_PROPOSED",
  "RESOLUTION_FORWARDED", "RESOLUTION_PROCESSING", "RESOLUTION_CASCADED", "RESOLUTION_ACCEPTED", "RESOLUTION_REJECTED", "RESOLVED", "ESCALATED"];
const OFFERED_RESOLUTIONS = ["REFUND", "REPLACEMENT", "CANCEL", "NO_ACTION"];
const PARENT_RESOLUTION = "R_PARENT";
const REPLY_WITHIN = { response: "PT2H", resolution: "P1D" };

const text = (value, max) => (value === undefined || value === null ? null : String(value).slice(0, max));
const tagValue = (tags, group, code) => (tags || []).find((t) => t.descriptor?.code === group)?.list?.find((e) => e.descriptor?.code === code)?.value;

/** why an incoming issue cannot be accepted, as { code, message } (IGM error codes), or null */
function problemWith(incoming) {
  if (!incoming || typeof incoming !== "object" || !text(incoming.id, 100)) return { code: "IGM001", message: "The issue needs an id" };
  const order = (incoming.refs || []).find((r) => r.ref_type === "ORDER");
  if (!order?.ref_id) return { code: "IGM002", message: "The issue must refer to an order (refs with ref_type ORDER)" };
  if (!Array.isArray(incoming.actions) || !incoming.actions.length) return { code: "IGM001", message: "The issue needs at least one action" };
  return null;
}

const orderIdOf = (incoming) => String((incoming.refs || []).find((r) => r.ref_type === "ORDER")?.ref_id || "");

/** our own entries in the issue: who we are, and who the complaint can be escalated to */
/** how IGM names the network participant behind an actor: its subscriber id and domain */
const orgOf = (config) => ({ name: `${config.subscriberId}::${config.domain}` });
const respondent = (config) => ({ id: config.subscriberId, type: "COUNTERPARTY_NP", info: { org: orgOf(config), person: { name: "Tickets and Guides Support" }, contact: { email: config.supportEmail, ...(config.supportPhone ? { phone: config.supportPhone } : {}) } } });
const grievanceOfficer = (config) => ({
  id: `${config.subscriberId}-GRO`, type: "COUNTERPARTY_NP_GRO",
  info: { org: orgOf(config), person: { name: "Grievance Officer, Tickets and Guides" }, contact: { email: config.supportEmail, ...(config.supportPhone ? { phone: config.supportPhone } : {}) } },
});

const ours = (issue, config) => ({ ...issue, actors: issue.actors.some((a) => a.id === respondent(config).id) ? issue.actors : [...issue.actors, respondent(config)] });

function addAction(issue, config, code, extra = {}, now = new Date()) {
  const action = { id: `S${issue.actions.length + 1}`, code, actionBy: config.subscriberId, at: now.toISOString(), ...extra };
  return { ...issue, actions: [...issue.actions, action], lastActionId: action.id, updatedAt: now.toISOString() };
}

/** a complaint received for the first time: we take it up and say so */
function openIssue(context, incoming, config, now = new Date()) {
  const first = incoming.actions[0];
  const issue = {
    issueId: String(incoming.id), transactionId: context.transaction_id, orderId: orderIdOf(incoming),
    status: "OPEN", level: incoming.level === "GRIEVANCE" ? "GRIEVANCE" : "ISSUE",
    categoryCode: text(incoming.descriptor?.code, 50), shortDesc: text(incoming.descriptor?.short_desc, 500), longDesc: text(incoming.descriptor?.long_desc, 4000),
    complainantId: text(incoming.complainant_id, 100), sourceId: text(incoming.source_id, 100),
    expectedResponseTime: REPLY_WITHIN.response, expectedResolutionTime: REPLY_WITHIN.resolution,
    actors: Array.isArray(incoming.actors) ? incoming.actors.slice(0, 20) : [], refs: Array.isArray(incoming.refs) ? incoming.refs.slice(0, 50) : [],
    actions: [{ id: String(first.id || "A1"), code: "OPEN", name: text(first.descriptor?.name, 100), shortDesc: text(first.descriptor?.short_desc, 500), refId: null, refType: null,
      actionBy: text(first.action_by, 100), at: first.updated_at || now.toISOString() }],
    resolutions: [], lastActionId: String(first.id || "A1"), createdAt: now.toISOString(), updatedAt: now.toISOString(),
  };
  return addAction({ ...ours(issue, config), status: "PROCESSING" }, config, "PROCESSING", { shortDesc: "Tickets and Guides has received the complaint" }, now);
}

/** what the buyer app did since we last heard: each new action is recorded, then we acknowledge once */
function applyBuyerActions(issue, incoming, config, now = new Date()) {
  const known = new Set(issue.actions.map((a) => a.id));
  const fresh = (incoming.actions || []).filter((a) => a?.id && !known.has(String(a.id)) && ACTIONS.includes(a.descriptor?.code));
  let next = issue;
  for (const action of fresh) {
    const code = action.descriptor.code;
    next = {
      ...next,
      actions: [...next.actions, { id: String(action.id), code, name: text(action.descriptor.name, 100), shortDesc: text(action.descriptor.short_desc, 500),
        refId: text(action.ref_id, 100), refType: text(action.ref_type, 50), actionBy: text(action.action_by, 100), at: action.updated_at || now.toISOString(),
        details: { media: action.descriptor.media, images: action.descriptor.images, tags: action.tags } }],
      lastActionId: String(action.id), updatedAt: now.toISOString(),
    };
    if (code === "CLOSED") next = { ...next, status: "CLOSED" };
    if (code === "ESCALATED") {
      next = { ...next, level: "GRIEVANCE", status: "PROCESSING", actors: next.actors.some((a) => a.type === "COUNTERPARTY_NP_GRO") ? next.actors : [...next.actors, grievanceOfficer(config)] };
    }
  }
  if (!fresh.length || next.status === "CLOSED") return { issue: next, changed: fresh.length > 0 };
  return { issue: addAction(next, config, "PROCESSING", { shortDesc: "Tickets and Guides is looking into it" }, now), changed: true };
}

const open = (issue) => issue.status === "OPEN" || issue.status === "PROCESSING";

/** ask the buyer for more information: items are { name, shortDesc } (for example INFO001 "Please send a photo of the ticket") */
function requestInfo(issue, items, config, now = new Date()) {
  if (!open(issue)) return { error: "This issue is already closed." };
  const wanted = (Array.isArray(items) ? items : []).filter((i) => i && String(i.shortDesc || "").trim());
  if (!wanted.length) return { error: "Say what information is needed." };
  let next = issue;
  wanted.slice(0, 5).forEach((item, index) => {
    next = addAction(next, config, "INFO_REQUESTED", { name: text(item.name, 100) || `INFO${String(next.actions.length + index).padStart(3, "0")}`, shortDesc: text(item.shortDesc, 500) }, now);
  });
  return { issue: { ...next, status: "PROCESSING" } };
}

/** offer the buyer a choice: options are { code: REFUND | REPLACEMENT | CANCEL | NO_ACTION, shortDesc, refundAmount? } */
function proposeResolutions(issue, options, config, maxRefund, now = new Date()) {
  if (!open(issue)) return { error: "This issue is already closed." };
  const list = Array.isArray(options) ? options : [];
  if (!list.length || list.some((o) => !OFFERED_RESOLUTIONS.includes(o?.code))) return { error: `Each option must be one of ${OFFERED_RESOLUTIONS.join(", ")}.` };
  if (list.some((o) => o.code === "REFUND" && !(Number(o.refundAmount) > 0 && Number(o.refundAmount) <= maxRefund))) {
    return { error: `A refund must be more than 0 and not more than ${maxRefund} (what the order was paid).` };
  }
  const base = issue.resolutions.length;
  const stamp = now.toISOString();
  const resolutions = [
    { id: PARENT_RESOLUTION, code: "PARENT", refId: null, shortDesc: "Providing resolution options. Please select one", proposedBy: config.subscriberId, refundAmount: null, at: stamp },
    ...list.map((o, i) => ({ id: `R${base + i + 1}`, code: o.code, refId: PARENT_RESOLUTION, shortDesc: text(o.shortDesc, 500), proposedBy: config.subscriberId,
      refundAmount: o.code === "REFUND" ? Number(o.refundAmount) : null, at: stamp })),
  ];
  const next = addAction({ ...issue, resolutions: [...issue.resolutions.filter((r) => r.id !== PARENT_RESOLUTION), ...resolutions] }, config, "RESOLUTION_PROPOSED",
    { refId: PARENT_RESOLUTION, refType: "RESOLUTIONS", shortDesc: "Resolution options have been offered" }, now);
  return { issue: { ...next, status: "PROCESSING" } };
}

/** the resolution the buyer accepted last, or null (a later rejection or a later proposal cancels it) */
function acceptedResolution(issue) {
  for (const action of [...issue.actions].reverse()) {
    if (action.code === "RESOLUTION_PROPOSED" || action.code === "RESOLUTION_REJECTED") return null;
    if (action.code === "RESOLUTION_ACCEPTED") return issue.resolutions.find((r) => r.id === action.refId) || null;
  }
  return null;
}

/** the accepted resolution has been carried out */
function resolve(issue, config, now = new Date()) {
  if (!open(issue)) return { error: "This issue is already closed." };
  const resolution = acceptedResolution(issue);
  if (!resolution) return { error: "The buyer has not accepted a resolution yet." };
  const next = addAction(issue, config, "RESOLVED", { refId: resolution.id, refType: "RESOLUTIONS", name: resolution.code, shortDesc: "The complaint has been resolved" }, now);
  return { issue: { ...next, status: "RESOLVED" }, resolution };
}

const duration = (value) => (value ? { duration: value } : undefined);

/** the issue as IGM 2.0.0 describes it, for on_issue and on_issue_status */
function toIssue(issue, config) {
  const descriptor = (a) => ({ code: a.code, ...(a.name ? { name: a.name } : {}), ...(a.shortDesc ? { short_desc: a.shortDesc } : {}),
    ...(a.details?.media ? { media: a.details.media } : {}), ...(a.details?.images ? { images: a.details.images } : {}) });
  const tags = (a) => (a.details?.tags ? { tags: a.details.tags } : {});
  /** who did it, by name: the person named in the actor the action is by */
  const actorDetails = (a) => { const name = issue.actors.find((x) => x.id === a.actionBy)?.info?.person?.name; return name ? { actor_details: { name } } : {}; };
  const respondentIds = issue.actors.filter((a) => a.type === "COUNTERPARTY_NP").map((a) => a.id);
  const resolverIds = issue.actors.filter((a) => a.type === "COUNTERPARTY_NP_GRO").map((a) => a.id);
  return {
    id: issue.issueId,
    status: issue.status,
    level: issue.level,
    created_at: issue.createdAt,
    updated_at: issue.updatedAt,
    expected_response_time: duration(issue.expectedResponseTime),
    expected_resolution_time: duration(issue.expectedResolutionTime),
    ...(issue.sourceId ? { source_id: issue.sourceId } : {}),
    ...(issue.complainantId ? { complainant_id: issue.complainantId } : {}),
    ...(respondentIds.length ? { respondent_ids: respondentIds } : {}),
    ...(resolverIds.length ? { resolver_ids: resolverIds } : {}),
    last_action_id: issue.lastActionId,
    actions: issue.actions.map((a) => ({
      id: a.id, descriptor: descriptor(a), ...(a.refId ? { ref_id: a.refId } : {}), ...(a.refType ? { ref_type: a.refType } : {}),
      updated_at: a.at, ...(a.actionBy ? { action_by: a.actionBy } : {}), ...actorDetails(a), ...tags(a),
    })),
    descriptor: { ...(issue.categoryCode ? { code: issue.categoryCode } : {}), ...(issue.shortDesc ? { short_desc: issue.shortDesc } : {}), ...(issue.longDesc ? { long_desc: issue.longDesc } : {}),
      ...(issue.raisedBy === "SELLER" && config.supportUrl ? { additional_desc: { url: config.supportUrl, content_type: "text/html" } } : {}) },
    actors: issue.actors,
    refs: issue.refs,
    ...(issue.resolutions.length ? {
      resolutions: issue.resolutions.map((r) => ({
        id: r.id, ...(r.refId ? { ref_id: r.refId, ref_type: "RESOLUTIONS" } : {}), descriptor: { code: r.code, ...(r.shortDesc ? { short_desc: r.shortDesc } : {}) },
        updated_at: r.at, proposed_by: r.proposedBy,
        ...(r.refundAmount ? { tags: [{ descriptor: { code: "RESOLUTION_DETAILS" }, list: [{ descriptor: { code: "REFUND_AMOUNT" }, value: String(r.refundAmount) }] }] } : {}),
      })),
    } : {}),
  };
}

module.exports = { ACTIONS, OFFERED_RESOLUTIONS, problemWith, orderIdOf, openIssue, applyBuyerActions, requestInfo, proposeResolutions, resolve, acceptedResolution, toIssue, tagValue };
