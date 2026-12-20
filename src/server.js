require("./env");
const { load, missing } = require("./config");
const { createApp } = require("./app");

const absent = missing();
if (absent.length) {
  console.error(`Set these in .env before starting (see .env.example): ${absent.join(", ")}`);
  process.exit(1);
}

const config = load();
createApp(config).listen(config.port, config.host, () => console.log(`ONDC seller app listening on port ${config.port} (${config.domain})`));
