/** How to reach TAG about an order. */
const createSupport = (config) => async ({ context, message }) => ({
  message: {
    support: {
      ref_id: String(message?.support?.ref_id || context.transaction_id),
      email: config.supportEmail,
      url: config.supportUrl,
      ...(config.supportPhone ? { phone: config.supportPhone } : {}),
    },
  },
});

module.exports = { createSupport };
