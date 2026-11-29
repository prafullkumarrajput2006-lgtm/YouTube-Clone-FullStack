const mongoose = require("mongoose");

const subscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    plan: {
      type: String,
      enum: ["free", "bronze", "silver", "gold"],
      required: true,
    },
    priceInr: { type: Number, required: true, default: 0 },
    status: {
      type: String,
      enum: ["created", "active", "expired", "cancelled"],
      default: "created",
    },
    razorpayOrderId: { type: String, default: "" },
    razorpayPaymentId: { type: String, default: "" },
    razorpaySignature: { type: String, default: "" },
    invoiceNumber: { type: String, required: true, unique: true },
    startedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    mode: { type: String, enum: ["razorpay", "sandbox"], default: "sandbox" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Subscription", subscriptionSchema);
