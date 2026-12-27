import mongoose from "mongoose";

const contactMessageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const subscriberSchema = new mongoose.Schema(
  { email: { type: String, required: true, lowercase: true, unique: true } },
  { timestamps: true },
);

export const ContactMessage = mongoose.model("ContactMessage", contactMessageSchema);
export const Subscriber = mongoose.model("Subscriber", subscriberSchema);
