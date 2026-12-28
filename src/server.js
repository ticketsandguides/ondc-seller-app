require("./env");
const { load, missing } = require("./config");
const { createPool } = require("./db/pool");
const { createMessageRepository } = require("./repositories/messageRepository");
const { createQuoteRepository } = require("./repositories/quoteRepository");
const { createOrderRepository } = require("./repositories/orderRepository");
const { createIssueRepository } = require("./repositories/issueRepository");
const { createSettlementRepository } = require("./repositories/settlementRepository");
const { createFormRepository } = require("./repositories/formRepository");
const { createOperations } = require("./operations/service");
const { sendCallback, sendRequest } = require("./ondc/protocol");
const { createActions } = require("./actions");
const { createMessages } = require("./orders/orderMessage");
const { createTagClient } = require("./tag/client");
const { createApp } = require("./http/app");

const absent = missing();
if (absent.length) {
  console.error(`Set these in .env before starting (see .env.example): ${absent.join(", ")}`);
  process.exit(1);
}

const config = load();
const { createObserver } = require("./observability/observer");
config.observer = createObserver(config);
if (config.observer.enabled) console.log(`Network observability on: logs go to ${new URL(config.observabilityUrl).host}`);
const pool = createPool();
pool.on("error", (error) => console.error("Database connection lost:", error.message));
const messages = createMessageRepository(pool);
const repositories = {
  quotes: createQuoteRepository(pool), orders: createOrderRepository(pool), issues: createIssueRepository(pool), settlements: createSettlementRepository(pool), forms: createFormRepository(pool),
};
const tag = createTagClient(config);
const actions = createActions(config, repositories, { tag });
const operations = createOperations(config, { ...repositories, messages, send: sendCallback, sendRequest, tag, orderMessage: createMessages(config).orderMessage, search: actions.search });
const app = createApp(config, { actions, messages, operations, forms: repositories.forms });

// stored messages carry buyers' details: they are deleted when their retention period ends
const purge = () => messages.purgeOlderThan(config.messageRetentionDays)
  .then((count) => count && console.log(`Deleted ${count} stored messages older than ${config.messageRetentionDays} days`))
  .catch((error) => console.error("Could not delete old messages:", error.message));
const purgeForms = () => repositories.forms.purgeOlderThan(config.messageRetentionDays).catch((error) => console.error("Could not delete old visitor forms:", error.message));
purge();
purgeForms();
setInterval(purgeForms, 24 * 3600 * 1000).unref();
setInterval(purge, 24 * 3600 * 1000).unref();

app.listen(config.port, config.host, () => console.log(`ONDC seller app listening on port ${config.port} (${config.domain})`));
