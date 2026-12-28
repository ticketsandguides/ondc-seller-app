/**
 * ONDC network observability: every call TAG receives or sends, with its ACK / NACK, is shared (personal details removed) with ONDC's analytics API.
 * Sharing never slows or breaks a booking: items wait in a short queue, are retried, and are dropped when ONDC stays unreachable.
 */
const { scrub } = require("./scrub");

const RETRY_DELAYS = [5000, 30000, 300000];
const MAX_QUEUE = 5000;
const PARALLEL = 3;

function createObserver(config, { fetchImpl = fetch, delays = RETRY_DELAYS, log = console } = {}) {
  const enabled = Boolean(config.observabilityEnabled && config.observabilityToken && config.observabilityUrl);
  const queue = [];
  let running = 0, dropped = 0;

  const push = async (item) => {
    const response = await fetchImpl(config.observabilityUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.observabilityToken}` },
      body: JSON.stringify(item),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`observability API answered ${response.status}`);
  };

  const drain = () => {
    while (running < PARALLEL && queue.length) {
      const entry = queue.shift();
      running++;
      push(entry.item)
        .catch((error) => {
          if (entry.tries < delays.length) setTimeout(() => { queue.push({ ...entry, tries: entry.tries + 1 }); drain(); }, delays[entry.tries]).unref();
          else { dropped++; log.error(`Observability item dropped (${entry.item.type}): ${error.message}`); }
        })
        .finally(() => { running--; drain(); });
    }
  };

  const enqueue = (type, data) => {
    if (!enabled) return;
    if (queue.length >= MAX_QUEUE) { dropped++; return; }
    try {
      queue.push({ item: { type, data: scrub(data) }, tries: 0 });
      drain();
    } catch (error) {
      log.error("Could not prepare an observability item:", error.message);
    }
  };

  /** a call and the synchronous answer that went with it; `answer` is the ACK / NACK body, or {status} when the other side gave no usable body */
  const record = (action, request, answer) => {
    if (!enabled || !request?.context) return;
    enqueue(action, request);
    if (answer && answer.message) enqueue(`${action}_response`, { context: request.context, ...answer });
    else if (answer && answer.status >= 400) enqueue("TECH-ERROR", { context: request.context, message: { ack: { status: "NACK" } }, error: { type: "TECH-ERROR", code: String(answer.status), message: `HTTP ${answer.status}` } });
  };

  return { enabled, record, stats: () => ({ queued: queue.length, running, dropped }) };
}

module.exports = { createObserver };
