import { inTransaction } from "../../config/db.js";
import { PUBLIC_LISTING_STATUSES } from "../../config/constants.js";
import { env } from "../../config/env.js";
import { stripe, toMinorUnits } from "../../services/stripe.js";
import { ApiError } from "../../utils/ApiError.js";
import { pageMeta } from "../../utils/query.js";
import { Listing, PUBLIC_FILTER } from "../listings/listing.model.js";
import { notify } from "../notifications/notifications.service.js";
import { Order } from "../orders/order.model.js";
import { User } from "../users/user.model.js";
import { Payment } from "./payment.model.js";

// Stripe's minimum session lifetime is 30 minutes. The listing is held slightly longer than that.
const SESSION_MINUTES = 31;
const HOLD_MINUTES = 35;
const minutesFromNow = (m) => new Date(Date.now() + m * 60 * 1000);

const latestPayment = (orderId) => Payment.findOne({ orderId }).sort({ createdAt: -1 });

async function callStripe(work) {
  try {
    return await work();
  } catch (err) {
    console.error("Stripe error:", err?.type, err?.code, err?.message);
    if (err?.code === "resource_missing") {
      throw new ApiError(404, "SESSION_NOT_FOUND", "Stripe does not recognise this checkout session.");
    }
    throw ApiError.gateway("Stripe is not responding right now. Your payment status has not changed. Please check again.");
  }
}

const releaseHold = (order) =>
  Listing.updateOne({ _id: order.listingId, reservedBy: order.buyerId }, { reservedBy: null, reservedUntil: null });

// ---------- applying what Stripe says ----------

function assertSessionMatches(session, payment, order) {
  const checks = {
    reference: session.client_reference_id === String(order._id),
    order: session.metadata?.orderId === String(order._id),
    listing: session.metadata?.listingId === String(order.listingId),
    buyer: session.metadata?.buyerId === String(order.buyerId),
    amount: session.amount_total === toMinorUnits(payment.amount) && payment.amount === order.amount,
    currency: session.currency === payment.currency,
  };
  const failed = Object.keys(checks).filter((key) => !checks[key]);
  if (failed.length) {
    console.error("Payment mismatch", { order: String(order._id), session: session.id, failed });
    throw ApiError.conflict(
      "The payment details do not match this order. It has not been confirmed. Please contact support.",
      "PAYMENT_MISMATCH",
    );
  }
}

const gatewaySummary = (session) => ({
  sessionStatus: session.status,
  paymentStatus: session.payment_status,
  amountTotal: session.amount_total,
  currency: session.currency,
  livemode: session.livemode,
});

async function markPaid(payment, order, session) {
  const transactionId =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!transactionId) throw ApiError.gateway("Stripe has not finished processing this payment. Please check again.");

  await inTransaction(async (tx) => {
    // Only the first verification passes this filter; every repeat is a no-op.
    const claimed = await Payment.updateOne(
      { _id: payment._id, status: { $in: ["pending", "failed"] } },
      { status: "paid", transactionId, paidAt: new Date(), gatewayResponse: gatewaySummary(session) },
      { session: tx },
    );
    if (!claimed.modifiedCount) return;

    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: "pending" },
      {
        status: "confirmed",
        paymentStatus: "paid",
        $push: { timeline: { status: "confirmed", note: "Payment verified with Stripe" } },
      },
      { session: tx, returnDocument: "after" },
    );
    if (!updated) throw ApiError.conflict("This order can no longer be paid. Please contact support.", "ORDER_NOT_PAYABLE");

    await Listing.updateOne(
      { _id: order.listingId },
      { status: "sold", isFeatured: false, reservedBy: null, reservedUntil: null },
      { session: tx },
    );
    await Order.updateMany(
      { listingId: order.listingId, _id: { $ne: order._id }, status: "pending" },
      { status: "cancelled", $push: { timeline: { status: "cancelled", note: "Sold to another buyer" } } },
      { session: tx },
    );
    await notify(
      order.buyerId,
      {
        type: "payment_success",
        title: "Payment successful",
        message: `Your order for “${order.listingSnapshot.title}” is confirmed.`,
        link: `/dashboard/user/orders/${order._id}`,
      },
      tx,
    );
    await notify(
      order.sellerId,
      {
        type: "new_order",
        title: "You have a new order",
        message: `“${order.listingSnapshot.title}” was sold. Ship it to the buyer.`,
        link: "/dashboard/seller/sales",
      },
      tx,
    );
  });
}

async function markExpired(payment, order, session) {
  const changed = await Payment.updateOne(
    { _id: payment._id, status: "pending" },
    { status: "failed", gatewayResponse: gatewaySummary(session) },
  );
  if (!changed.modifiedCount) return;
  await Order.updateOne({ _id: order._id, status: "pending" }, { paymentStatus: "failed" });
  await releaseHold(order);
}

// Brings one payment in line with Stripe. Safe to call any number of times.
async function syncPayment(payment, order) {
  if (["paid", "refunded"].includes(payment.status)) return;
  const session = await callStripe(() => stripe.checkout.sessions.retrieve(payment.stripeSessionId));
  assertSessionMatches(session, payment, order);
  if (session.status === "complete" && session.payment_status === "paid") return markPaid(payment, order, session);
  if (session.status === "expired") return markExpired(payment, order, session);
}

export async function syncOrder(order) {
  if (order.status !== "pending") return;
  const payment = await latestPayment(order._id);
  if (payment?.status === "pending") await syncPayment(payment, order);
}

// There is no webhook, so a buyer who pays and closes the tab is caught here, when orders are next viewed.
export async function syncPendingOrders(filter) {
  const pending = await Order.find({ ...filter, status: "pending", paymentStatus: "unpaid" }).sort({ createdAt: -1 }).limit(5);
  await Promise.allSettled(pending.map(syncOrder));
}

// ---------- checkout ----------

async function getPurchasableListing(listingId, buyer) {
  const listing = await Listing.findOne({ _id: listingId, ...PUBLIC_FILTER });
  if (!listing) throw ApiError.conflict("This listing is no longer available.", "LISTING_UNAVAILABLE");
  if (listing.sellerId.equals(buyer._id)) throw ApiError.conflict("You cannot buy your own listing.", "OWN_LISTING");
  const seller = await User.findOne({ _id: listing.sellerId, role: "seller", sellerStatus: "approved", isBanned: { $ne: true } });
  if (!seller) throw ApiError.conflict("This seller is not accepting orders.", "LISTING_UNAVAILABLE");
  return listing;
}

// Holds the listing for one buyer so two people can never pay for the same item.
async function holdListing(listing, buyer) {
  if (listing.reservedBy && !listing.reservedBy.equals(buyer._id)) {
    if (listing.reservedUntil > new Date()) {
      throw ApiError.conflict(
        "Another buyer is checking out with this item. If they do not pay, it becomes available again shortly.",
        "LISTING_RESERVED",
      );
    }
    // The previous hold lapsed. Make sure that buyer did not pay before handing the item over.
    const previous = await Order.findOne({ listingId: listing._id, buyerId: listing.reservedBy, status: "pending" });
    if (previous) await syncOrder(previous);
  }
  const held = await Listing.findOneAndUpdate(
    {
      _id: listing._id,
      ...PUBLIC_FILTER,
      price: listing.price,
      $or: [{ reservedBy: null }, { reservedBy: buyer._id }, { reservedUntil: { $lte: new Date() } }],
    },
    { reservedBy: buyer._id, reservedUntil: minutesFromNow(HOLD_MINUTES) },
    { returnDocument: "after" },
  );
  if (!held) throw ApiError.conflict("This listing just changed or was sold. Please refresh the page.", "LISTING_UNAVAILABLE");
  return held;
}

async function lockOrder(orderId) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: "pending", $or: [{ checkoutLockUntil: null }, { checkoutLockUntil: { $lte: new Date() } }] },
    { checkoutLockUntil: new Date(Date.now() + 60000) },
    { returnDocument: "after" },
  );
  if (!order) throw ApiError.conflict("Checkout is already starting. Please wait a moment.", "CHECKOUT_IN_PROGRESS");
  return order;
}

async function openSession(order, listing, buyer) {
  const metadata = {
    orderId: String(order._id),
    listingId: String(listing._id),
    buyerId: String(buyer._id),
    sellerId: String(listing.sellerId),
    buyerEmail: buyer.email,
    productTitle: listing.title.slice(0, 200),
    amount: String(order.amount),
    currency: order.currency,
  };
  const session = await callStripe(() =>
    stripe.checkout.sessions.create({
      mode: "payment",
      // Cards settle immediately, so no asynchronous confirmation is needed.
      allowed_payment_method_types: ["card"],
      client_reference_id: metadata.orderId,
      customer_email: buyer.email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: order.currency,
            unit_amount: toMinorUnits(order.amount),
            product_data: { name: listing.title, images: listing.images.slice(0, 1) },
          },
        },
      ],
      metadata,
      payment_intent_data: { metadata },
      expires_at: Math.floor(minutesFromNow(SESSION_MINUTES).getTime() / 1000),
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.clientUrl}/payment/cancel?order_id=${metadata.orderId}`,
    }),
  );
  await Payment.create({
    orderId: order._id,
    stripeSessionId: session.id,
    amount: order.amount,
    currency: order.currency,
    gatewayResponse: gatewaySummary(session),
  });
  return session.url;
}

// Closes an unpaid session. If the buyer paid in the meantime, that payment is applied instead.
async function closeOpenSession(order) {
  const payment = await latestPayment(order._id);
  if (payment?.status !== "pending") return;
  try {
    const session = await stripe.checkout.sessions.expire(payment.stripeSessionId);
    await markExpired(payment, order, session);
  } catch {
    // Expiring fails once the buyer has paid, or when Stripe is unreachable. Find out which.
    await syncPayment(payment, order);
    const { status } = await Payment.findById(payment._id);
    if (status === "pending") throw ApiError.gateway("Stripe is not responding right now. Please try again.");
  }
}

async function beginCheckout(order, listing, buyer) {
  const locked = await lockOrder(order._id);
  try {
    // An earlier attempt may still be open, or may already have been paid.
    const previous = await latestPayment(locked._id);
    if (previous?.status === "pending") {
      const session = await callStripe(() => stripe.checkout.sessions.retrieve(previous.stripeSessionId));
      if (session.status === "open" && locked.amount === listing.price) {
        return { orderId: locked._id, url: session.url };
      }
      await closeOpenSession(locked);
    }
    const current = await Order.findById(locked._id);
    if (current.status !== "pending") throw ApiError.conflict("This order has already been paid.", "ALREADY_PAID");

    const held = await holdListing(listing, buyer);
    current.amount = held.price;
    current.paymentStatus = "unpaid";
    await current.save();
    try {
      return { orderId: current._id, url: await openSession(current, held, buyer) };
    } catch (err) {
      await releaseHold(current);
      throw err;
    }
  } finally {
    await Order.updateOne({ _id: locked._id }, { checkoutLockUntil: null });
  }
}

export async function startCheckout(buyer, { listingId, shippingAddress }) {
  const listing = await getPurchasableListing(listingId, buyer);
  // Reject early so a reserved item does not leave an empty order behind.
  if (listing.reservedBy && !listing.reservedBy.equals(buyer._id)) await holdListing(listing, buyer);

  const key = { buyerId: buyer._id, listingId: listing._id, status: "pending" };
  const upsert = () =>
    Order.findOneAndUpdate(
      key,
      {
        $set: { shippingAddress },
        $setOnInsert: {
          sellerId: listing.sellerId,
          listingSnapshot: {
            title: listing.title,
            image: listing.images[0],
            condition: listing.condition,
            location: listing.location,
          },
          amount: listing.price,
          currency: env.currency,
          paymentStatus: "unpaid",
          timeline: [{ status: "pending", note: "Order placed", at: new Date() }],
        },
      },
      { upsert: true, returnDocument: "after", runValidators: true },
    );
  // Two simultaneous clicks can both try to insert; the unique index lets one win and the other reuses it.
  const order = await upsert().catch((err) => (err?.code === 11000 ? upsert() : Promise.reject(err)));
  return beginCheckout(order, listing, buyer);
}

const ownOrder = async (orderId, buyer) => {
  const order = await Order.findOne({ _id: orderId, buyerId: buyer._id });
  if (!order) throw ApiError.notFound("Order");
  return order;
};

export async function retryCheckout(orderId, buyer) {
  const order = await ownOrder(orderId, buyer);
  if (order.paymentStatus === "paid") throw ApiError.conflict("This order has already been paid.", "ALREADY_PAID");
  if (order.status !== "pending") throw ApiError.conflict("This order can no longer be paid.", "ORDER_NOT_PAYABLE");
  return beginCheckout(order, await getPurchasableListing(order.listingId, buyer), buyer);
}

// ---------- verification ----------

const statusOf = async (orderId) => {
  const [order, payment] = await Promise.all([Order.findById(orderId).lean(), latestPayment(orderId).lean()]);
  return {
    orderId: order._id,
    listingId: order.listingId,
    title: order.listingSnapshot?.title,
    amount: order.amount,
    currency: order.currency,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    transactionId: payment?.transactionId ?? null,
    isFinal: order.status !== "pending" || order.paymentStatus === "failed",
    canRetry: order.status === "pending",
  };
};

export async function verifySession(sessionId, buyer) {
  const payment = await Payment.findOne({ stripeSessionId: sessionId });
  if (!payment) throw new ApiError(404, "SESSION_NOT_FOUND", "We could not find this checkout session.");
  const order = await ownOrder(payment.orderId, buyer);
  await syncPayment(payment, order);
  return statusOf(order._id);
}

export async function checkOrderPayment(orderId, buyer) {
  const order = await ownOrder(orderId, buyer);
  await syncOrder(order);
  return statusOf(order._id);
}

export async function cancelOrder(orderId, buyer) {
  const order = await ownOrder(orderId, buyer);
  if (order.status === "pending") await closeOpenSession(order);
  const cancelled = await Order.findOneAndUpdate(
    { _id: order._id, status: "pending" },
    { status: "cancelled", $push: { timeline: { status: "cancelled", note: "Cancelled by buyer" } } },
    { returnDocument: "after" },
  );
  if (!cancelled) throw ApiError.conflict("Only unpaid orders can be cancelled. You can request a refund instead.");
  await releaseHold(cancelled);
  return cancelled;
}

// ---------- refunds and transactions (admin) ----------

export async function refundOrder(orderId) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound("Order");
  const payment = await Payment.findOne({ orderId, status: "paid" });
  if (order.paymentStatus !== "paid" || !payment) throw ApiError.conflict("Only paid orders can be refunded.");

  try {
    await stripe.refunds.create(
      { payment_intent: payment.transactionId, metadata: { orderId: String(order._id) } },
      { idempotencyKey: `refund_${order._id}` },
    );
  } catch (err) {
    // A previous attempt may have refunded at Stripe but failed to save here.
    if (err?.code !== "charge_already_refunded") {
      console.error("Refund failed:", err?.message);
      throw ApiError.gateway("Stripe could not process this refund. Nothing has changed. Please try again.");
    }
  }

  await inTransaction(async (tx) => {
    const claimed = await Payment.updateOne({ _id: payment._id, status: "paid" }, { status: "refunded" }, { session: tx });
    if (!claimed.modifiedCount) return;
    const before = await Order.findOneAndUpdate(
      { _id: order._id },
      {
        status: "refunded",
        paymentStatus: "refunded",
        ...(order.refundRequest?.status
          ? { "refundRequest.status": "approved", "refundRequest.resolvedAt": new Date() }
          : {}),
        $push: { timeline: { status: "refunded", note: "Refund issued through Stripe" } },
      },
      { session: tx },
    );
    // The item never left the seller, so it can be sold again.
    if (before.status === "confirmed") {
      await Listing.updateOne({ _id: order.listingId, status: "sold" }, { status: PUBLIC_LISTING_STATUSES[0] }, { session: tx });
    }
    for (const [userId, link] of [
      [order.buyerId, `/dashboard/user/orders/${order._id}`],
      [order.sellerId, "/dashboard/seller/sales"],
    ]) {
      await notify(
        userId,
        { type: "order_refunded", title: "Order refunded", message: `“${order.listingSnapshot.title}” was refunded.`, link },
        tx,
      );
    }
  });
}

export async function listTransactions(q) {
  const [result] = await Payment.aggregate([
    { $match: q.status ? { status: q.status } : {} },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: (q.page - 1) * q.limit },
          { $limit: q.limit },
          { $lookup: { from: "orders", localField: "orderId", foreignField: "_id", as: "order" } },
          { $set: { order: { $first: "$order" } } },
          { $lookup: { from: "users", localField: "order.buyerId", foreignField: "_id", as: "buyer" } },
          { $lookup: { from: "users", localField: "order.sellerId", foreignField: "_id", as: "seller" } },
          { $set: { buyer: { $first: "$buyer" }, seller: { $first: "$seller" } } },
          {
            $project: {
              transactionId: 1, orderId: 1, amount: 1, currency: 1, method: 1, status: 1, createdAt: 1, paidAt: 1,
              title: "$order.listingSnapshot.title",
              "buyer.name": 1, "buyer.email": 1,
              "seller.name": 1, "seller.email": 1,
            },
          },
        ],
        total: [{ $count: "n" }],
      },
    },
  ]);
  return { items: result.items, meta: pageMeta(q, result.total[0]?.n ?? 0) };
}
