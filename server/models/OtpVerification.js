const mongoose = require("mongoose");

const otpVerificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    channel: { type: String, enum: ["email", "sms"], default: "email" },
    destination: { type: String, required: true },
    otpHash: { type: String, required: true },
    deviceId: { type: String, required: true },
    deviceLabel: { type: String, default: "Browser Device" },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
    city: { type: String, default: "" },
    trustDevice: { type: Boolean, default: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

module.exports = mongoose.model("OtpVerification", otpVerificationSchema);
