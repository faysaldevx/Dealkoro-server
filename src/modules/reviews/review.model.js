import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const reviewSchema = new mongoose.Schema(
  {
    orderId: { type: ObjectId, ref: "Order", required: true, unique: true },
    reviewerId: { type: ObjectId, ref: "User", required: true, index: true },
    sellerId: { type: ObjectId, ref: "User", required: true, index: true },
    listingId: { type: ObjectId, ref: "Listing", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export const Review = mongoose.model("Review", reviewSchema);
