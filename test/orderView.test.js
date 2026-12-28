const test = require("node:test");
const assert = require("node:assert");
const { orderMessage } = require("../src/orders/orderMessage");

const order = {
  orderId: "O1", status: "ACTIVE", visitDate: "2027-01-20", visitTime: null, paidAmount: "30", paymentReference: "p1", billing: { name: "A" }, cancellations: [],
  createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z",
  lines: [{ catalogItemId: "L7-adult", listingId: 7, title: "Tour", ticketType: "ADULT", quantity: 1, cancelledQuantity: 0, unitPrice: "30" }],
  view: { kind: "events", place: { name: "Tour", address: "Guwahati", image: "/uploads/a.jpg" } },
};
const imageUrl = (path) => `https://site.example${path}`;

test("an order describes the visit as its offer did: the place, its picture, the category and the quantity limits", () => {
  const { order: sent } = orderMessage(order, { imageUrl, gps: "26.1,91.7" });
  assert.strictEqual(sent.provider.descriptor.name, "Tickets and Guides");
  assert.strictEqual(sent.provider.locations[0].id, "L7");
  assert.strictEqual(sent.provider.locations[0].gps, "26.1,91.7");
  assert.strictEqual(sent.provider.locations[0].descriptor.short_desc, "Guwahati");
  const [parent, ticket] = sent.items;
  assert.deepStrictEqual([parent.id, parent.descriptor.code, parent.descriptor.name], ["L7", "ABSTRACT", ticket.descriptor.name.split(" (")[0]]);
  assert.deepStrictEqual(sent.items[0].category_ids, ["C2"]);
  assert.strictEqual(sent.items[0].descriptor.images[0].url, "https://site.example/uploads/a.jpg");
  assert.deepStrictEqual(ticket.quantity.minimum, { count: 1 });
  assert.deepStrictEqual(ticket.quantity.maximum, { count: 10 });
});

test("an order placed before the place was kept is still answered, with the provider alone", () => {
  const { order: sent } = orderMessage({ ...order, view: null }, {});
  assert.deepStrictEqual(sent.provider, { id: "TAG" });
});
