const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const RDS_CA = path.join(__dirname, "../../db/certs/aws-rds-global-bundle.pem");

/** the database server's certificate is always checked, except for a database on this machine by name */
function createPool(env = process.env) {
  const local = !env.DB_HOST || env.DB_HOST === "localhost" || env.DB_HOST === "127.0.0.1";
  return new Pool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT) || 5432,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: local ? false : { rejectUnauthorized: true, ca: fs.readFileSync(RDS_CA, "utf8") },
    max: 5,
    connectionTimeoutMillis: 8000,
  });
}

module.exports = { createPool };
