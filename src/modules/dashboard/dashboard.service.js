import { PUBLIC_LISTING_STATUSES, TIMEZONE } from "../../config/constants.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { syncPendingOrders } from "../payments/payments.service.js";
import { Review } from "../reviews/review.model.js";
import { SellerApplication } from "../sellerApplications/sellerApplication.model.js";
import { User } from "../users/user.model.js";

const MONTHS = 6;

const monthKeys = () => {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-")
    .map(Number);
  return Array.from({ length: MONTHS }, (_, i) =>
    new Date(Date.UTC(year, month - MONTHS + i, 1)).toISOString().slice(0, 7),
  );
};

// Grouped per month in MongoDB; months without data are filled with zeros.
async function monthly(model, match, fields = { count: { $sum: 1 } }) {
  const keys = monthKeys();
  const rows = await model.aggregate([
    { $match: { ...match, createdAt: { $gte: new Date(`${keys[0]}-01T00:00:00+06:00`) } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TIMEZONE } }, ...fields } },
    { $sort: { _id: 1 } },
  ]);
  const byMonth = Object.fromEntries(rows.map(({ _id, ...values }) => [_id, values]));
  const zeros = Object.fromEntries(Object.keys(fields).map((f) => [f, 0]));
  return keys.map((month) => ({ month, ...zeros, ...byMonth[month] }));
}

const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
const isPaid = { $eq: ["$paymentStatus", "paid"] };
const paidAmount = { $sum: { $cond: [isPaid, "$amount", 0] } };
const withoutId = (row, zeros) => {
  const { _id, ...rest } = row ?? {};
  return { ...zeros, ...rest };
};

export async function adminAnalytics() {
  await syncPendingOrders({});
  const [[users], pendingApplications, statuses, [orders], listingTrend, orderTrend, popularCategories, approvalTrend, topSellers] =
    await Promise.all([
      User.aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            totalSellers: countIf({ $eq: ["$role", "seller"] }),
            pendingSellers: countIf({ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "pending"] }] }),
            approvedSellers: countIf({ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] }),
          },
        },
      ]),
      SellerApplication.countDocuments({ status: "pending" }),
      Listing.aggregate([
        { $match: { isDeleted: false } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
        { $sort: { count: -1 } },
      ]),
      Order.aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: countIf(isPaid),
            totalRevenue: paidAmount,
            refundRequests: countIf({ $eq: ["$refundRequest.status", "requested"] }),
          },
        },
      ]),
      monthly(Listing, { isDeleted: false }),
      monthly(Order, {}, { count: { $sum: 1 }, revenue: paidAmount }),
      Listing.aggregate([
        { $match: { isDeleted: false, status: { $in: [...PUBLIC_LISTING_STATUSES, "sold"] } } },
        {
          $group: {
            _id: "$categoryId",
            listings: { $sum: 1 },
            views: { $sum: "$views" },
            sold: countIf({ $eq: ["$status", "sold"] }),
          },
        },
        { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
        { $project: { listings: 1, views: 1, sold: 1, name: { $ifNull: [{ $first: "$category.name" }, "Removed"] } } },
        { $sort: { listings: -1, views: -1 } },
        { $limit: 6 },
      ]),
      monthly(SellerApplication, {}, {
        approved: countIf({ $eq: ["$status", "approved"] }),
        rejected: countIf({ $eq: ["$status", "rejected"] }),
        pending: countIf({ $eq: ["$status", "pending"] }),
      }),
      User.aggregate([
        { $match: { role: "seller", sellerStatus: "approved" } },
        {
          $lookup: {
            from: Listing.collection.name, localField: "_id", foreignField: "sellerId", as: "listings",
            pipeline: [{ $match: { isDeleted: false } }, { $count: "count" }],
          },
        },
        {
          $lookup: {
            from: Order.collection.name, localField: "_id", foreignField: "sellerId", as: "orders",
            pipeline: [
              { $match: { paymentStatus: "paid" } },
              { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: "$amount" } } },
            ],
          },
        },
        {
          $project: {
            name: 1,
            businessName: 1,
            listings: { $ifNull: [{ $first: "$listings.count" }, 0] },
            orders: { $ifNull: [{ $first: "$orders.count" }, 0] },
            revenue: { $ifNull: [{ $first: "$orders.revenue" }, 0] },
          },
        },
        { $sort: { revenue: -1, listings: -1, _id: 1 } },
        { $limit: 6 },
      ]),
    ]);

  return {
    totals: {
      ...withoutId(users, { totalUsers: 0, totalSellers: 0, pendingSellers: 0, approvedSellers: 0 }),
      ...withoutId(orders, { totalOrders: 0, paidOrders: 0, totalRevenue: 0, refundRequests: 0 }),
      pendingApplications,
      totalListings: statuses.reduce((sum, s) => sum + s.count, 0),
    },
    listingStatus: statuses,
    listingTrend,
    orderTrend,
    popularCategories,
    approvalTrend,
    topSellers,
  };
}

export async function sellerAnalytics(sellerId) {
  await syncPendingOrders({ sellerId });
  const paid = { sellerId, paymentStatus: "paid" };
  const [[listings], [orders], salesTrend, recentOrders] = await Promise.all([
    Listing.aggregate([
      { $match: { sellerId, isDeleted: false } },
      {
        $group: {
          _id: null,
          totalListings: { $sum: 1 },
          activeListings: countIf({ $in: ["$status", PUBLIC_LISTING_STATUSES] }),
          pendingListings: countIf({ $eq: ["$status", "pending"] }),
          soldListings: countIf({ $eq: ["$status", "sold"] }),
          totalViews: { $sum: "$views" },
        },
      },
    ]),
    Order.aggregate([
      { $match: paid },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$amount" },
          pendingShipments: countIf({ $eq: ["$status", "confirmed"] }),
        },
      },
    ]),
    monthly(Order, paid, { count: { $sum: 1 }, revenue: { $sum: "$amount" } }),
    Order.find(paid).sort({ createdAt: -1 }).limit(5).populate("buyerId", "name").select("listingSnapshot amount status createdAt buyerId").lean(),
  ]);
  return {
    totals: {
      ...withoutId(listings, { totalListings: 0, activeListings: 0, pendingListings: 0, soldListings: 0, totalViews: 0 }),
      ...withoutId(orders, { totalOrders: 0, totalRevenue: 0, pendingShipments: 0 }),
    },
    salesTrend,
    recentOrders,
  };
}

export async function buyerAnalytics(user) {
  await syncPendingOrders({ buyerId: user._id });
  const [[orders], wishlistCount, recentOrders, recentReviews] = await Promise.all([
    Order.aggregate([
      { $match: { buyerId: user._id } },
      { $group: { _id: null, totalOrders: { $sum: 1 }, totalSpent: paidAmount } },
    ]),
    Listing.countDocuments({ _id: { $in: user.wishlist }, isDeleted: false, sellerBlocked: { $ne: true } }),
    Order.find({ buyerId: user._id }).sort({ createdAt: -1 }).limit(5).select("listingSnapshot amount status paymentStatus createdAt").lean(),
    Review.find({ reviewerId: user._id }).sort({ createdAt: -1 }).limit(3).populate("listingId", "title").lean(),
  ]);
  return {
    totals: { ...withoutId(orders, { totalOrders: 0, totalSpent: 0 }), wishlistCount },
    recentOrders,
    recentReviews,
  };
}
