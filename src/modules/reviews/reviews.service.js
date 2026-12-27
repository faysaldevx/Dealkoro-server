import { ApiError } from "../../utils/ApiError.js";
import { paginate } from "../../utils/query.js";
import { Order } from "../orders/order.model.js";
import { Review } from "./review.model.js";

const list = (filter) =>
  Review.find(filter)
    .sort({ createdAt: -1 })
    .populate("reviewerId", "name profileImage")
    .populate("sellerId", "name businessName")
    .populate("listingId", "title images")
    .lean();

export async function createReview(reviewerId, { orderId, rating, comment }) {
  const order = await Order.findOne({ _id: orderId, buyerId: reviewerId });
  if (!order) throw ApiError.notFound("Order");
  if (order.status !== "delivered") throw ApiError.conflict("You can review an order once it has been delivered.");
  if (await Review.exists({ orderId })) throw ApiError.conflict("You have already reviewed this order.", "DUPLICATE");
  return Review.create({ orderId, reviewerId, sellerId: order.sellerId, listingId: order.listingId, rating, comment });
}

export const listFor = (filter, q) => paginate(list(filter), filter, Review, q);

export async function deleteReview(id) {
  if (!(await Review.findByIdAndDelete(id))) throw ApiError.notFound("Review");
}
