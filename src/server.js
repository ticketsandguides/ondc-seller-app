require("./env");
const { load, missing } = require("./config");
const { createPool } = require("./db/pool");
const { createMessageRepository } = require("./repositories/messageRepository");
const { createQuoteRepository } = require("./repositories/quoteRepository");
const { createActions } = require("./actions");
const { createApp } = require("./http/app");

const absent = missing();
if (absent.length) {
  console.error(`Set these in .env before starting (see .env.example): ${absent.join(", ")}`);
  process.exit(1);
}

const config = load();
const pool = createPool();
pool.on("error", (error) => console.error("Database connection lost:", error.message));
const app = createApp(config, {
  actions: createActions(config, { quotes: createQuoteRepository(pool) }),
  messages: createMessageRepository(pool),
});
app.listen(config.port, config.host, () => console.log(`ONDC seller app listening on port ${config.port} (${config.domain})`));
