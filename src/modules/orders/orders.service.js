import { ApiError } from "../../utils/ApiError.js";
import { containsRegex, paginate } from "../../utils/query.js";
import { notify } from "../notifications/notifications.service.js";
import { Payment } from "../payments/payment.model.js";
import { refundOrder, syncOrder, syncPendingOrders } from "../payments/payments.service.js";
import { Review } from "../reviews/review.model.js";
import { PUBLIC_SELLER_FIELDS, User } from "../users/user.model.js";
import { Order } from "./order.model.js";

const REFUND_WINDOW_DAYS = 7;

const list = (filter) =>
  Order.find(filter)
    .sort({ createdAt: -1 })
    .select("-checkoutLockUntil -__v")
    .populate("buyerId", "name email phone")
    .populate("sellerId", PUBLIC_SELLER_FIELDS)
    .lean();

export async function listPurchases(buyerId, q) {
  await syncPendingOrders({ buyerId });
  const filter = { buyerId, ...(q.status ? { status: q.status } : {}) };
  const { items, meta } = await paginate(list(filter), filter, Order, q);
  const reviewed = await Review.distinct("orderId", { orderId: { $in: items.map((o) => o._id) } });
  const done = new Set(reviewed.map(String));
  return { items: items.map((o) => ({ ...o, isReviewed: done.has(String(o._id)) })), meta };
}

export async function listSales(sellerId, q) {
  await syncPendingOrders({ sellerId });
  // Sellers only see orders once Stripe has confirmed the money.
  const filter = { sellerId, paymentStatus: { $in: ["paid", "refunded"] }, ...(q.status ? { status: q.status } : {}) };
  return paginate(list(filter), filter, Order, q);
}

export async function listAll(q) {
  await syncPendingOrders({});
  const filter = {};
  if (q.status) filter.status = q.status;
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.refund) filter["refundRequest.status"] = "requested";
  if (q.from || q.to) {
    filter.createdAt = {
      ...(q.from ? { $gte: new Date(`${q.from}T00:00:00+06:00`) } : {}),
      ...(q.to ? { $lte: new Date(`${q.to}T23:59:59.999+06:00`) } : {}),
    };
  }
  if (q.search) {
    const term = q.search.replace(/^#/, "");
    const re = containsRegex(term);
    const people = await User.distinct("_id", { $or: [{ name: re }, { email: re }] });
    filter.$or = [{ buyerId: { $in: people } }, { sellerId: { $in: people } }];
    // Orders are shown by the end of their id, so allow searching for that fragment.
    if (/^[a-f\d]{4,24}$/i.test(term)) {
      filter.$or.push({
        $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: term.toLowerCase() } },
      });
    }
  }
  return paginate(list(filter), filter, Order, q);
}

export async function getOrder(id, viewer) {
  const scope =
    viewer.role === "admin" ? {} : { $or: [{ buyerId: viewer._id }, { sellerId: viewer._id, paymentStatus: { $in: ["paid", "refunded"] } }] };
  const found = await Order.findOne({ _id: id, ...scope });
  if (!found) throw ApiError.notFound("Order");
  // A Stripe outage must not hide the order itself.
  await syncOrder(found).catch(() => {});

  const [order, payment, review] = await Promise.all([
    list({ _id: id }).findOne(),
    Payment.findOne({ orderId: id }).sort({ createdAt: -1 }).select("transactionId method status paidAt").lean(),
    Review.findOne({ orderId: id }).lean(),
  ]);
  return { ...order, payment, review };
}

async function transition(filter, update, refusal) {
  const order = await Order.findOneAndUpdate(filter, update, { returnDocument: "after" });
  if (order) return order;
  const { status, paymentStatus, refundRequest, ...owned } = filter;
  if (!(await Order.exists(owned))) throw ApiError.notFound("Order");
  throw ApiError.conflict(refusal, "INVALID_TRANSITION");
}

export async function markShipped(id, sellerId) {
  const order = await transition(
    { _id: id, sellerId, status: "confirmed", paymentStatus: "paid" },
    { status: "shipped", $push: { timeline: { status: "shipped", note: "Shipped by seller" } } },
    "Only confirmed, paid orders can be marked as shipped.",
  );
  await notify(order.buyerId, {
    type: "order_shipped",
    title: "Your order is on its way",
    message: `“${order.listingSnapshot.title}” has been shipped. Mark it delivered once it arrives.`,
    link: `/dashboard/user/orders/${order._id}`,
  });
  return order;
}

export async function markDelivered(id, buyerId) {
  const order = await transition(
    { _id: id, buyerId, status: "shipped", paymentStatus: "paid" },
    { status: "delivered", $push: { timeline: { status: "delivered", note: "Received by buyer" } } },
    "Only shipped orders can be marked as delivered.",
  );
  await notify(order.sellerId, {
    type: "order_delivered",
    title: "Order delivered",
    message: `The buyer received “${order.listingSnapshot.title}”.`,
    link: "/dashboard/seller/sales",
  });
  return order;
}

export async function markSaleDelivered(id, sellerId) {
  const order = await transition(
    { _id: id, sellerId, status: "shipped", paymentStatus: "paid" },
    { status: "delivered", $push: { timeline: { status: "delivered", note: "Marked delivered by seller" } } },
    "Only shipped orders can be marked as delivered.",
  );
  await notify(order.buyerId, {
    type: "order_delivered",
    title: "Your order was delivered",
    message: `The seller marked “${order.listingSnapshot.title}” as delivered. You can review it now, or request a refund within ${REFUND_WINDOW_DAYS} days if there is a problem.`,
    link: `/dashboard/user/orders/${order._id}`,
  });
  return order;
}

export async function requestRefund(id, buyerId, reason) {
  const order = await Order.findOne({ _id: id, buyerId });
  if (!order) throw ApiError.notFound("Order");
  const deliveredAt = order.timeline.findLast((t) => t.status === "delivered")?.at;
  const tooLate = deliveredAt && Date.now() - deliveredAt.getTime() > REFUND_WINDOW_DAYS * 864e5;
  if (order.paymentStatus !== "paid" || tooLate) {
    throw ApiError.conflict(`Refunds can be requested for paid orders up to ${REFUND_WINDOW_DAYS} days after delivery.`);
  }
  return transition(
    { _id: id, buyerId, paymentStatus: "paid", "refundRequest.status": { $exists: false } },
    { refundRequest: { status: "requested", reason, requestedAt: new Date() } },
    "A refund has already been requested for this order.",
  );
}

export async function resolveRefund(id, approve) {
  if (approve) return refundOrder(id);
  const order = await Order.findOneAndUpdate(
    { _id: id, "refundRequest.status": "requested" },
    { "refundRequest.status": "declined", "refundRequest.resolvedAt": new Date() },
    { returnDocument: "after" },
  );
  if (!order) throw ApiError.conflict("There is no open refund request on this order.");
  await notify(order.buyerId, {
    type: "refund_declined",
    title: "Refund request declined",
    message: `Your refund request for “${order.listingSnapshot.title}” was declined.`,
    link: `/dashboard/user/orders/${order._id}`,
  });
}

