/** ACK / NACK answers, the checks every incoming request passes, and sending the on_* reply to the buyer app. */
const { authorizationHeader, parseHeader, verifySignature } = require("./crypto");

const ack = () => ({ message: { ack: { status: "ACK" } } });
const nack = (code, message, type = "CONTEXT-ERROR") => ({ message: { ack: { status: "NACK" } }, error: { type, code, message } });

/** Refuses anything not signed by the buyer app named in the context (and by the gateway, when it relays a search). */
function requireSignature(lookup) {
  return async (req, res, next) => {
    try {
      const headers = [req.get("authorization")];
      if (req.get("x-gateway-authorization")) headers.push(req.get("x-gateway-authorization"));
      for (const [index, header] of headers.entries()) {
        const parsed = parseHeader(header);
        const publicKey = parsed && (await lookup(parsed.subscriberId, parsed.uniqueKeyId));
        if (!publicKey || !verifySignature(parsed, req.rawBody || "", publicKey)) return res.status(401).json(nack("10001", "Invalid signature"));
        if (index === 0 && parsed.subscriberId !== req.body?.context?.bap_id) return res.status(401).json(nack("10001", "Signer is not the buyer app in the context"));
      }
      next();
    } catch (error) {
      console.error("Signature check failed:", error.message);
      res.status(503).json(nack("31001", "Could not verify the request, try again", "CORE-ERROR"));
    }
  };
}

/** replies go only to an HTTPS address on the buyer app's own host, so a request cannot point the server anywhere else */
function buyerUrl(context, endpoint) {
  const url = new URL(context.bap_uri);
  const host = url.hostname.toLowerCase(), id = String(context.bap_id).toLowerCase().split("/")[0];
  if (url.protocol !== "https:" || (host !== id && !host.endsWith(`.${id}`))) throw new Error("bap_uri is not an HTTPS address of the buyer app");
  return `${url.origin}${url.pathname.replace(/\/$/, "")}/${endpoint}`;
}

const callbackUrl = (context, action) => buyerUrl(context, `on_${action}`);

/** a message TAG starts (for example a recon), to the buyer app's own address */
async function sendRequest(config, context, action, payload, fetchImpl = fetch) {
  return post(config, buyerUrl(context, action), { ...context, action }, payload, fetchImpl);
}

async function sendCallback(config, context, action, payload, fetchImpl = fetch) {
  return post(config, callbackUrl(context, action), { ...context, action: `on_${action}` }, payload, fetchImpl);
}

async function post(config, url, context, payload, fetchImpl) {
  const body = JSON.stringify({
    context: { ...context, bpp_id: config.subscriberId, bpp_uri: config.subscriberUrl, timestamp: new Date().toISOString() },
    ...payload,
  });
  const sent = JSON.parse(body);
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorizationHeader(body, config) },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (config.observer) {
    const answer = await response.clone().json().catch(() => null);
    config.observer.record(context.action, sent, answer?.message ? answer : { status: response.status });
  }
  if (!response.ok) throw Object.assign(new Error(`buyer app answered ${response.status}`), { sent });
  return sent;
}

module.exports = { ack, nack, requireSignature, callbackUrl, buyerUrl, sendCallback, sendRequest };
