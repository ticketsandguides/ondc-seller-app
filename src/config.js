require("./env");

const REQUIRED = ["SUBSCRIBER_ID", "UNIQUE_KEY_ID", "SUBSCRIBER_URL", "SIGNING_PRIVATE_KEY", "SIGNING_PUBLIC_KEY", "ENCRYPTION_PRIVATE_KEY", "ONDC_PUBLIC_KEY", "SELLER_CHANNEL_KEY", "DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"];

function load(env = process.env) {
  return {
    port: Number(env.PORT) || 9004,
    subscriberId: env.SUBSCRIBER_ID,
    uniqueKeyId: env.UNIQUE_KEY_ID,
    // buyer apps add "/select" and the like to this, so it carries no trailing slash
    subscriberUrl: env.SUBSCRIBER_URL && env.SUBSCRIBER_URL.replace(/\/+$/, ""),
    signingPrivateKey: env.SIGNING_PRIVATE_KEY,
    signingPublicKey: env.SIGNING_PUBLIC_KEY,
    encryptionPrivateKey: env.ENCRYPTION_PRIVATE_KEY,
    ondcPublicKey: env.ONDC_PUBLIC_KEY,
    requestId: env.REQUEST_ID,
    lookupUrl: env.ONDC_LOOKUP_URL || "https://preprod.registry.ondc.org/v2.0/lookup",
    domain: env.DOMAIN || "ONDC:TRV14",
    country: env.COUNTRY || "IND",
    supportEmail: env.SUPPORT_EMAIL || "ticketsandguides@gmail.com",
    supportPhone: env.SUPPORT_PHONE || "",
    supportUrl: env.SUPPORT_URL || "https://ticketsandguides.com/contact",
    messageRetentionDays: Math.max(Number(env.MESSAGE_RETENTION_DAYS) || 365, 180),
    host: env.HOST || "127.0.0.1",
    requestsPerMinute: Number(env.REQUESTS_PER_MINUTE) || 1200,
    catalogApiUrl: (env.CATALOG_API_URL || "https://dev.ticketsandguides.com/api").replace(/\/$/, ""),
    channelKey: env.SELLER_CHANNEL_KEY,
    // TAG staff API for complaints and settlements: off unless a key of at least 32 characters is set
    staffApiKey: String(env.STAFF_API_KEY || "").length >= 32 ? env.STAFF_API_KEY : "",
    // empty (the ONDC way): any registered buyer app may confirm. Naming buyer apps limits confirm to them.
    approvedBuyerApps: String(env.APPROVED_BUYER_APPS || "").split(",").map((id) => id.trim()).filter(Boolean),
    // buyer apps that only certify us (ONDC Workbench): nobody visits, so each of their orders is treated as visited once confirmed. Never set in production.
    certificationBuyerApps: String(env.CERTIFICATION_BUYER_APPS || "").split(",").map((id) => id.trim()).filter(Boolean),
    defaultGps: env.DEFAULT_GPS || null,
    publicSiteApiUrl: env.PUBLIC_API_URL || "https://dev.ticketsandguides.com",
    // the most days one listing is offered for in one catalogue: each day is a fulfillment of its own
    maxFulfillmentDays: Number(env.MAX_FULFILLMENT_DAYS) || 14,
    catalogPageSize: Number(env.CATALOG_PAGE_SIZE) || 50, // listings in one page of an on_search; a longer catalogue is sent in pages
    // ONDC network observability: logs of every call, shared with ONDC. Off unless switched on and given a token (preprod and production tokens differ).
    observabilityEnabled: String(env.NO_ENABLED).toLowerCase() === "true",
    observabilityUrl: env.NO_URL || "https://analytics-api-pre-prod.aws.ondc.org/v1/api/push-txn-logs",
    observabilityToken: env.NO_TOKEN || "",
    termsUrl: env.TERMS_URL || "https://ticketsandguides.com/terms",
  };
}

const missing = (env = process.env) => REQUIRED.filter((name) => !env[name]);

module.exports = { load, missing };
