import mongoose from "mongoose";
import { CONDITIONS, LISTING_STATUSES, PUBLIC_LISTING_STATUSES } from "../../config/constants.js";

const { ObjectId } = mongoose.Schema.Types;

const listingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    images: { type: [String], required: true },
    price: { type: Number, required: true, min: 0 },
    categoryId: { type: ObjectId, ref: "Category", required: true },
    condition: { type: String, enum: CONDITIONS, required: true },
    location: { type: String, required: true, trim: true },
    sellerId: { type: ObjectId, ref: "User", required: true },
    status: { type: String, enum: LISTING_STATUSES, default: "pending" },
    isFeatured: { type: Boolean, default: false },
    views: { type: Number, default: 0 },
    // Soft delete keeps order history intact.
    isDeleted: { type: Boolean, default: false },
    // Set while the seller is banned or suspended.
    sellerBlocked: { type: Boolean, default: false },
    // Held for one buyer while their Stripe Checkout Session is open.
    reservedBy: { type: ObjectId, ref: "User", default: null },
    reservedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

listingSchema.index({ status: 1, isDeleted: 1, createdAt: -1 });
listingSchema.index({ status: 1, categoryId: 1, price: 1 });
listingSchema.index({ status: 1, views: -1 });
listingSchema.index({ sellerId: 1, createdAt: -1 });

export const PUBLIC_FILTER = {
  status: { $in: PUBLIC_LISTING_STATUSES },
  isDeleted: false,
  sellerBlocked: { $ne: true },
};

export const isReserved = (listing) => Boolean(listing.reservedBy && listing.reservedUntil > new Date());

export const Listing = mongoose.model("Listing", listingSchema);
