import mongoose from "mongoose";
import { ROLES, SELLER_STATUSES } from "../../config/constants.js";

// Better Auth creates these documents. Password hashes live in its separate `account` collection.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, unique: true },
    emailVerified: { type: Boolean, default: false },
    profileImage: { type: String, default: "" },
    phone: { type: String, default: "" },
    address: { type: String, default: "" },
    role: { type: String, enum: ROLES, default: "user", index: true },
    sellerStatus: { type: String, enum: [...SELLER_STATUSES, null], default: null, index: true },
    businessName: { type: String, default: "" },
    businessDescription: { type: String, default: "" },
    isBanned: { type: Boolean, default: false },
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: "Listing" }],
  },
  { timestamps: true, collection: "users" },
);

export const User = mongoose.model("User", userSchema);

// What anyone may see about a seller.
export const PUBLIC_SELLER_FIELDS = "name profileImage businessName businessDescription createdAt";
