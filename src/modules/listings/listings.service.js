import { PUBLIC_LISTING_STATUSES } from "../../config/constants.js";
import { ApiError } from "../../utils/ApiError.js";
import { containsRegex, paginate } from "../../utils/query.js";
import { Category } from "../categories/category.model.js";
import { notify } from "../notifications/notifications.service.js";
import { Order } from "../orders/order.model.js";
import { Review } from "../reviews/review.model.js";
import { PUBLIC_SELLER_FIELDS } from "../users/user.model.js";
import { isReserved, Listing, PUBLIC_FILTER } from "./listing.model.js";

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  "price-asc": { price: 1, _id: -1 },
  "price-desc": { price: -1, _id: -1 },
  popular: { views: -1, _id: -1 },
};

export function buildFilter(base, q) {
  const filter = { ...base };
  if (q.search) {
    // Every word must appear somewhere in the title or the description.
    filter.$and = q.search.split(/\s+/).filter(Boolean).slice(0, 8).map((word) => {
      const re = containsRegex(word);
      return { $or: [{ title: re }, { description: re }] };
    });
  }
  if (q.category) filter.categoryId = q.category;
  if (q.condition) filter.condition = q.condition;
  if (q.location) filter.location = containsRegex(q.location);
  if (q.seller) filter.sellerId = q.seller;
  if (q.featured) filter.isFeatured = true;
  if (q.status) filter.status = q.status;
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.price = {
      ...(q.minPrice !== undefined ? { $gte: q.minPrice } : {}),
      ...(q.maxPrice !== undefined ? { $lte: q.maxPrice } : {}),
    };
  }
  return filter;
}

// Reservation and moderation internals stay on the server.
export function toPublic(listing) {
  const { reservedBy, reservedUntil, sellerBlocked, isDeleted, __v, ...rest } = listing;
  return {
    ...rest,
    isAvailable:
      PUBLIC_LISTING_STATUSES.includes(rest.status) &&
      !isDeleted &&
      !sellerBlocked &&
      !isReserved({ reservedBy, reservedUntil }),
  };
}

const find = (filter, sort) =>
  Listing.find(filter)
    .sort(SORTS[sort] ?? SORTS.newest)
    .populate("categoryId", "name")
    .populate("sellerId", PUBLIC_SELLER_FIELDS)
    .lean();

async function page(filter, q) {
  const { items, meta } = await paginate(find(filter, q.sort), filter, Listing, q);
  return { items: items.map(toPublic), meta };
}

export const browse = (q) => page(buildFilter(PUBLIC_FILTER, q), q);
export const listMine = (sellerId, q) => page(buildFilter({ sellerId, isDeleted: false }, q), q);
export const listAll = (q) => page(buildFilter({ isDeleted: false }, q), q);

export async function getListing(id, viewer) {
  const listing = await find({ _id: id }).findOne();
  const isPublic =
    listing && [...PUBLIC_LISTING_STATUSES, "sold"].includes(listing.status) && !listing.isDeleted && !listing.sellerBlocked;
  const canPreview = listing && viewer && (viewer.role === "admin" || viewer._id.equals(listing.sellerId?._id));
  if (!isPublic && !canPreview) throw ApiError.notFound("Listing");

  const [rating] = await Review.aggregate([
    { $match: { sellerId: listing.sellerId?._id } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    { $project: { _id: 0, average: { $round: ["$average", 1] }, count: 1 } },
  ]);
  return { ...toPublic(listing), sellerRating: rating ?? { average: 0, count: 0 } };
}

export const recordView = (id) => Listing.updateOne({ _id: id, ...PUBLIC_FILTER }, { $inc: { views: 1 } }, { timestamps: false });

async function assertCategory(id) {
  if (!(await Category.exists({ _id: id, isActive: true }))) throw ApiError.badRequest("Choose a valid category.");
}

export async function createListing(sellerId, data) {
  await assertCategory(data.categoryId);
  return Listing.create({ ...data, sellerId, status: "pending" });
}

// An edit or delete must not race with a buyer who is on the Stripe page.
const notReserved = () => ({
  $or: [{ reservedBy: null }, { reservedUntil: null }, { reservedUntil: { $lte: new Date() } }],
});

async function explainRefusal(id, sellerId) {
  const listing = await Listing.findOne({ _id: id, sellerId, isDeleted: false });
  if (!listing) throw ApiError.notFound("Listing");
  if (listing.status === "sold") throw ApiError.conflict("A sold listing cannot be changed.");
  throw ApiError.conflict("A buyer is paying for this listing right now. Try again in a few minutes.", "LISTING_RESERVED");
}

export async function updateListing(id, sellerId, data) {
  await assertCategory(data.categoryId);
  const listing = await Listing.findOneAndUpdate(
    { _id: id, sellerId, isDeleted: false, status: { $ne: "sold" }, ...notReserved() },
    // Edited content goes back through moderation.
    { ...data, status: "pending", isFeatured: false },
    { returnDocument: "after" },
  );
  return listing ?? explainRefusal(id, sellerId);
}

export async function deleteListing(id, sellerId) {
  const listing = await Listing.findOneAndUpdate(
    { _id: id, sellerId, isDeleted: false, status: { $ne: "sold" }, ...notReserved() },
    { isDeleted: true, isFeatured: false },
  );
  return listing ?? explainRefusal(id, sellerId);
}

// ---------- admin ----------

export async function moderate(id, status) {
  const from = status === "approved" ? ["pending", "rejected"] : ["pending", ...PUBLIC_LISTING_STATUSES];
  const listing = await Listing.findOneAndUpdate(
    { _id: id, isDeleted: false, status: { $in: from }, ...(status === "rejected" ? notReserved() : {}) },
    { status, ...(status === "rejected" ? { isFeatured: false } : {}) },
    { returnDocument: "after" },
  );
  if (!listing) throw ApiError.conflict("This listing is sold, being purchased, or already has that status.");
  await notify(listing.sellerId, {
    type: `listing_${status}`,
    title: status === "approved" ? "Your listing is live" : "Your listing was rejected",
    message:
      status === "approved"
        ? `“${listing.title}” is now visible to buyers.`
        : `“${listing.title}” did not pass moderation. Edit it and submit again.`,
    link: "/dashboard/seller/listings",
  });
  return listing;
}

export async function setFeatured(id, isFeatured) {
  const listing = await Listing.findOneAndUpdate({ _id: id, ...PUBLIC_FILTER }, { isFeatured }, { returnDocument: "after" });
  if (!listing) throw ApiError.conflict("Only live listings can be featured.");
  return listing;
}

export async function removeListing(id) {
  const listing = await Listing.findOneAndUpdate(
    { _id: id, isDeleted: false, status: { $ne: "sold" }, ...notReserved() },
    { isDeleted: true, isFeatured: false },
  );
  if (!listing) throw ApiError.conflict("This listing is sold, being purchased, or already removed.");
  await notify(listing.sellerId, {
    type: "listing_removed",
    title: "Your listing was removed",
    message: `“${listing.title}” was removed by our moderation team.`,
    link: "/dashboard/seller/listings",
  });
}

export const salesByListing = async (sellerId) => {
  const rows = await Order.aggregate([
    { $match: { sellerId, paymentStatus: "paid" } },
    { $group: { _id: "$listingId", revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), { revenue: r.revenue, orders: r.orders }]));
};
