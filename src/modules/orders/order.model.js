import mongoose from "mongoose";
import { ORDER_PAYMENT_STATUSES, ORDER_STATUSES } from "../../config/constants.js";

const { ObjectId } = mongoose.Schema.Types;

const orderSchema = new mongoose.Schema(
  {
    buyerId: { type: ObjectId, ref: "User", required: true },
    sellerId: { type: ObjectId, ref: "User", required: true },
    listingId: { type: ObjectId, ref: "Listing", required: true },
    // What the buyer agreed to, even if the listing changes later.
    listingSnapshot: { title: String, image: String, condition: String, location: String },
    amount: { type: Number, required: true },
    currency: { type: String, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: "pending" },
    paymentStatus: { type: String, enum: ORDER_PAYMENT_STATUSES, default: "unpaid" },
    shippingAddress: {
      fullName: { type: String, required: true },
      phone: { type: String, required: true },
      address: { type: String, required: true },
      city: { type: String, required: true },
      note: { type: String, default: "" },
    },
    timeline: [{ _id: false, status: String, note: String, at: { type: Date, default: Date.now } }],
    refundRequest: {
      status: { type: String, enum: ["requested", "approved", "declined"] },
      reason: String,
      requestedAt: Date,
      resolvedAt: Date,
    },
    checkoutLockUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
// A buyer can only have one unpaid order per listing, so retries reuse it.
orderSchema.index(
  { buyerId: 1, listingId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" }, name: "one_pending_order" },
);

export const Order = mongoose.model("Order", orderSchema);
