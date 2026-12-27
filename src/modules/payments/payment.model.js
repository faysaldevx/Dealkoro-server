import mongoose from "mongoose";
import { PAYMENT_STATUSES } from "../../config/constants.js";

const paymentSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    stripeSessionId: { type: String, required: true, unique: true },
    // Stripe PaymentIntent id, known once the payment succeeds.
    transactionId: { type: String },
    amount: { type: Number, required: true },
    currency: { type: String, required: true },
    method: { type: String, default: "stripe_card" },
    status: { type: String, enum: PAYMENT_STATUSES, default: "pending" },
    gatewayResponse: { type: mongoose.Schema.Types.Mixed, default: {} },
    paidAt: Date,
  },
  { timestamps: true },
);

paymentSchema.index(
  { transactionId: 1 },
  { unique: true, partialFilterExpression: { transactionId: { $type: "string" } } },
);
// An order can never hold two successful payments.
paymentSchema.index(
  { orderId: 1 },
  { unique: true, partialFilterExpression: { status: "paid" }, name: "one_paid_payment" },
);

export const Payment = mongoose.model("Payment", paymentSchema);
