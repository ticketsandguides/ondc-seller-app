const test = require("node:test");
const assert = require("node:assert");
const { buildCatalog, customerPrice } = require("../src/catalog/build");

const config = { publicSiteApiUrl: "https://api.example.com", termsUrl: "https://example.com/terms" };
const listing = { id: 7, title: "Festival", price: 2500, childPrice: 350, platformFeeMode: "ON_TOP", platformFeeRate: 10, location: "Kamrup", image: "/api/partner/files/a" };
const intent = { category: { descriptor: { code: "CULTURE_HERITAGE" } } };

test("the price is what the website charges", () => {
  assert.strictEqual(customerPrice(2500, listing), "2750");
  assert.strictEqual(customerPrice(1000, { platformFeeMode: "FROM_TOTAL", platformFeeRate: 10 }), "1000");
  assert.strictEqual(customerPrice(null, listing), null);
});

test("a listing becomes a location, a parent item and one item per ticket type", () => {
  const provider = buildCatalog([listing], intent, config, "2026-12-20").providers[0];
  assert.deepStrictEqual(provider.items.map((i) => i.id), ["L7", "L7-adult", "L7-child"]);
  assert.strictEqual(provider.items[1].price.value, "2750");
  assert.strictEqual(provider.items[1].descriptor.images[0].url, "https://api.example.com/api/partner/files/a");
});

test("sold-out, past and unpriced listings, and other categories, are not offered", () => {
  for (const bad of [{ pricePlan: { soldOut: true } }, { eventEndDate: "2026-12-01" }, { price: 0 }]) {
    assert.strictEqual(buildCatalog([{ ...listing, ...bad }], intent, config, "2026-12-20"), null);
  }
  assert.strictEqual(buildCatalog([listing], { category: { descriptor: { code: "FOOD_DINING" } } }, config, "2026-12-20"), null);
});
