import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { call, gateway, makeCategory, makeListing, makeSeller, makeUser, payAtStripe, refunds, sessions, teardown } from "./helpers.js";
import { Listing } from "../src/modules/listings/listing.model.js";
import { Notification } from "../src/modules/notifications/notification.model.js";
import { Order } from "../src/modules/orders/order.model.js";
import { Payment } from "../src/modules/payments/payment.model.js";

const shippingAddress = { fullName: "Rahim Uddin", phone: "01712345678", address: "House 1, Road 2", city: "Dhaka" };
let buyer, rival, seller, admin, category, listing;

before(async () => {
  [buyer, rival, seller, admin, category] = await Promise.all([
    makeUser(), makeUser(), makeSeller(), makeUser({ role: "admin" }), makeCategory(),
  ]);
});
beforeEach(async () => {
  gateway.down = false;
  listing = await makeListing(seller, category);
});
after(teardown);

const checkout = (as = buyer, extra = {}) =>
  call("POST", "/payments/checkout", { as, body: { listingId: listing._id, shippingAddress, ...extra } });
const sessionOf = (res) => res.data.url.split("/").pop();
const verify = (sessionId, as = buyer) => call("POST", "/payments/verify", { as, body: { sessionId } });

test("the price comes from the database, never from the request", async () => {
  const res = await checkout(buyer, { price: 1, amount: 1, sellerId: rival._id });
  assert.equal(res.status, 201);
  const session = sessions.get(sessionOf(res));
  assert.equal(session.amount_total, 1500000);
  assert.equal(session.metadata.sellerId, String(seller._id));
  assert.equal(session.metadata.buyerEmail, buyer.email);
});

test("an unpaid session never confirms the order", async () => {
  const res = await checkout();
  const verified = await verify(sessionOf(res));
  assert.equal(verified.status, 200);
  assert.equal(verified.data.paymentStatus, "unpaid");
  assert.equal(verified.data.isFinal, false);
});

test("a paid session confirms once, even when verified concurrently", async () => {
  const id = sessionOf(await checkout());
  payAtStripe(id);
  const results = await Promise.all([verify(id), verify(id), verify(id)]);
  for (const r of results) assert.equal(r.data?.orderStatus, "confirmed", JSON.stringify(r.error));
  const orderId = results[0].data.orderId;
  assert.equal(await Payment.countDocuments({ orderId, status: "paid" }), 1);
  assert.equal((await Order.findById(orderId)).timeline.length, 2);
  assert.equal((await Listing.findById(listing._id)).status, "sold");
  assert.equal(await Notification.countDocuments({ userId: seller._id, type: "new_order", message: /Walton/ }), 1);
});

test("another user cannot verify, view or cancel the order", async () => {
  const res = await checkout();
  payAtStripe(sessionOf(res));
  assert.equal((await verify(sessionOf(res), rival)).status, 404);
  assert.equal((await call("GET", `/orders/${res.data.orderId}`, { as: rival })).status, 404);
  assert.equal((await call("POST", `/orders/${res.data.orderId}/cancel`, { as: rival })).status, 404);
  assert.equal((await Order.findById(res.data.orderId)).status, "pending");
});

for (const [field, tamper] of [
  ["amount", (s) => (s.amount_total = 100)],
  ["currency", (s) => (s.currency = "usd")],
  ["order", (s) => (s.metadata = { ...s.metadata, orderId: "x" })],
  ["buyer", (s) => (s.metadata = { ...s.metadata, buyerId: "x" })],
]) {
  test(`a mismatched ${field} is refused`, async () => {
    const res = await checkout();
    tamper(payAtStripe(sessionOf(res)));
    const verified = await verify(sessionOf(res));
    assert.equal(verified.error?.code, "PAYMENT_MISMATCH");
    assert.equal((await Order.findById(res.data.orderId)).paymentStatus, "unpaid");
  });
}

test("a Stripe outage changes nothing and can be retried", async () => {
  const res = await checkout();
  payAtStripe(sessionOf(res));
  gateway.down = true;
  const failed = await verify(sessionOf(res));
  assert.equal(failed.status, 502);
  assert.equal((await Payment.findOne({ orderId: res.data.orderId })).status, "pending");
  gateway.down = false;
  assert.equal((await verify(sessionOf(res))).data.paymentStatus, "paid");
});

test("returning from checkout and buying again reuses the order and session", async () => {
  const [first, second] = [await checkout(), await checkout()];
  assert.equal(first.data.orderId, second.data.orderId);
  assert.equal(first.data.url, second.data.url);
  const retried = await call("POST", `/payments/orders/${first.data.orderId}/retry`, { as: buyer });
  assert.equal(retried.data.url, first.data.url);
});

test("simultaneous clicks create a single order", async () => {
  await Promise.all([checkout(), checkout(), checkout()]);
  assert.equal(await Order.countDocuments({ listingId: listing._id }), 1);
  assert.equal(await Payment.countDocuments({ status: "pending", amount: 15000, orderId: (await Order.findOne({ listingId: listing._id }))._id }), 1);
});

test("an expired session fails the payment and allows a retry", async () => {
  const res = await checkout();
  sessions.get(sessionOf(res)).status = "expired";
  const status = await call("GET", `/payments/orders/${res.data.orderId}/status`, { as: buyer });
  assert.equal(status.data.paymentStatus, "failed");
  const retried = await call("POST", `/payments/orders/${res.data.orderId}/retry`, { as: buyer });
  assert.equal(retried.status, 200);
  assert.notEqual(retried.data.url, res.data.url);
});

test("an item in checkout is held, and freed when the buyer cancels", async () => {
  const res = await checkout();
  assert.equal((await checkout(rival)).error.code, "LISTING_RESERVED");
  assert.equal((await call("POST", `/orders/${res.data.orderId}/cancel`, { as: buyer })).status, 200);
  assert.equal(sessions.get(sessionOf(res)).status, "expired");
  assert.equal((await checkout(rival)).status, 201);
});

test("a buyer who paid but never returned keeps the item when the hold lapses", async () => {
  const res = await checkout();
  payAtStripe(sessionOf(res));
  await Listing.updateOne({ _id: listing._id }, { reservedUntil: new Date(Date.now() - 1000) });
  assert.equal((await checkout(rival)).status, 409);
  assert.equal((await Order.findById(res.data.orderId)).paymentStatus, "paid");
});

test("cancelling an order that was just paid does not lose the payment", async () => {
  const res = await checkout();
  payAtStripe(sessionOf(res));
  assert.equal((await call("POST", `/orders/${res.data.orderId}/cancel`, { as: buyer })).status, 409);
  assert.equal((await Order.findById(res.data.orderId)).status, "confirmed");
});

test("own, pending and sold listings cannot be bought; admins cannot buy", async () => {
  assert.equal((await checkout(seller)).error.code, "OWN_LISTING");
  assert.equal((await checkout(admin)).status, 403);
  await Listing.updateOne({ _id: listing._id }, { status: "pending" });
  assert.equal((await checkout()).error.code, "LISTING_UNAVAILABLE");
});

test("fulfilment, review and refund follow the allowed order", async () => {
  const id = sessionOf(await checkout());
  payAtStripe(id);
  const { orderId } = (await verify(id)).data;
  const review = { orderId, rating: 5, comment: "Exactly as described" };

  assert.equal((await call("PATCH", `/orders/${orderId}/deliver`, { as: buyer })).status, 409);
  assert.equal((await call("POST", "/reviews", { as: buyer, body: review })).status, 409);
  assert.equal((await call("PATCH", `/orders/${orderId}/ship`, { as: await makeSeller() })).status, 404);
  assert.equal((await call("PATCH", `/orders/${orderId}/ship`, { as: seller })).status, 200);
  assert.equal((await call("PATCH", `/orders/${orderId}/ship`, { as: seller })).status, 409);
  assert.equal((await call("PATCH", `/orders/${orderId}/deliver`, { as: buyer })).status, 200);

  assert.equal((await call("POST", "/reviews", { as: rival, body: review })).status, 404);
  assert.equal((await call("POST", "/reviews", { as: buyer, body: { ...review, rating: 6 } })).status, 400);
  assert.equal((await call("POST", "/reviews", { as: buyer, body: review })).status, 201);
  assert.equal((await call("POST", "/reviews", { as: buyer, body: review })).status, 409);

  const reason = "The battery does not hold a charge";
  assert.equal((await call("POST", `/orders/${orderId}/refund-request`, { as: buyer, body: { reason } })).status, 200);
  assert.equal((await call("POST", `/orders/admin/${orderId}/refund`, { as: buyer, body: { approve: true } })).status, 403);
  assert.equal((await call("POST", `/orders/admin/${orderId}/refund`, { as: admin, body: { approve: true } })).status, 200);
  assert.equal((await call("POST", `/orders/admin/${orderId}/refund`, { as: admin, body: { approve: true } })).status, 409);
  assert.equal(refunds.length, 1);
  assert.equal((await Order.findById(orderId)).status, "refunded");
});

test("the seller can mark a shipped order delivered, and only their own", async () => {
  const id = sessionOf(await checkout());
  payAtStripe(id);
  const { orderId } = (await verify(id)).data;
  const deliver = (as) => call("PATCH", `/orders/${orderId}/sale-delivered`, { as });

  assert.equal((await deliver(seller)).status, 409);
  await call("PATCH", `/orders/${orderId}/ship`, { as: seller });
  assert.equal((await deliver(buyer)).status, 403);
  assert.equal((await deliver(await makeSeller())).status, 404);
  assert.equal((await deliver(seller)).status, 200);
  assert.equal((await deliver(seller)).status, 409);

  const { data } = await call("GET", "/dashboard/admin", { as: admin });
  const row = data.topSellers.find((s) => s._id === String(seller._id));
  assert.ok(row.orders >= 1 && row.revenue > 0 && row.listings >= 1);
  const details = await call("GET", `/users/${buyer._id}`, { as: admin });
  assert.ok(details.data.recentOrders.some((o) => o._id === orderId));
});

test("the transaction list names both parties without private fields", async () => {
  const id = sessionOf(await checkout());
  payAtStripe(id);
  await verify(id);
  const { data } = await call("GET", "/payments/admin/transactions?status=paid", { as: admin });
  assert.equal(data[0].transactionId, `pi_${id}`);
  assert.deepEqual(data[0].buyer, { name: buyer.name, email: buyer.email });
  assert.deepEqual(data[0].seller, { name: seller.name, email: seller.email });
});
