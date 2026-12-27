import mongoose from "mongoose";
import { SELLER_STATUSES } from "../../config/constants.js";

const { ObjectId } = mongoose.Schema.Types;

const sellerApplicationSchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: "User", required: true, index: true },
    businessName: { type: String, required: true, trim: true },
    businessDescription: { type: String, default: "" },
    // Identity documents stay in the database and are only served to admins, never to an image host.
    nidOrDocument: {
      filename: String,
      contentType: String,
      data: { type: Buffer, select: false },
    },
    status: { type: String, enum: SELLER_STATUSES, default: "pending" },
    reviewedBy: { type: ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { timestamps: true },
);

sellerApplicationSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" }, name: "one_pending_application" },
);

export const SellerApplication = mongoose.model("SellerApplication", sellerApplicationSchema);
