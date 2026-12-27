import { ApiError } from "../../utils/ApiError.js";
import { containsRegex, paginate } from "../../utils/query.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { User } from "./user.model.js";

export async function updateProfile(user, data) {
  const { businessName, businessDescription, ...common } = data;
  Object.assign(user, common);
  if (user.role === "seller") {
    if (businessName !== undefined) user.businessName = businessName;
    if (businessDescription !== undefined) user.businessDescription = businessDescription;
  }
  return user.save();
}

export function listUsers(q) {
  const filter = {};
  if (q.role) filter.role = q.role;
  if (q.sellerStatus) filter.sellerStatus = q.sellerStatus;
  if (q.banned) filter.isBanned = q.banned === "true" ? true : { $ne: true };
  if (q.search) filter.$or = [{ name: containsRegex(q.search) }, { email: containsRegex(q.search) }];
  return paginate(User.find(filter).sort({ createdAt: -1 }).select("-wishlist -__v").lean(), filter, User, q);
}

export async function getUserDetails(id) {
  const user = await User.findById(id).select("-wishlist -__v").lean();
  if (!user) throw ApiError.notFound("User");
  const paid = { paymentStatus: "paid" };
  const [listings, [bought], [sold], recentListings, recentSales, recentOrders] = await Promise.all([
    Listing.countDocuments({ sellerId: user._id, isDeleted: false }),
    Order.aggregate([
      { $match: { buyerId: user._id, ...paid } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amount" } } },
    ]),
    Order.aggregate([
      { $match: { sellerId: user._id, ...paid } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amount" } } },
    ]),
    Listing.find({ sellerId: user._id, isDeleted: false }).sort({ createdAt: -1 }).limit(5).select("title price status").lean(),
    Order.find({ sellerId: user._id, ...paid }).sort({ createdAt: -1 }).limit(5).select("listingSnapshot.title amount status").lean(),
    Order.find({ buyerId: user._id }).sort({ createdAt: -1 }).limit(5).select("listingSnapshot.title amount status").lean(),
  ]);
  return {
    ...user,
    stats: {
      listings,
      purchases: bought?.count ?? 0,
      spent: bought?.total ?? 0,
      sales: sold?.count ?? 0,
      revenue: sold?.total ?? 0,
    },
    recentListings,
    recentSales,
    recentOrders,
  };
}

export async function setBanned(id, isBanned) {
  const user = await User.findOneAndUpdate({ _id: id, role: { $ne: "admin" } }, { isBanned }, { returnDocument: "after" });
  if (!user) throw ApiError.conflict("Admins cannot be banned.");
  await Listing.updateMany({ sellerId: id }, { sellerBlocked: isBanned || user.sellerStatus !== "approved" });
}
