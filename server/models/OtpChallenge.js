const mongoose = require("mongoose");

const otpChallengeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  otpHash: { type: String, required: true },
  channel: { type: String, enum: ["email", "sms"], default: "email" },
  destination: { type: String, required: true },
  deviceId: { type: String, required: true },
  deviceLabel: { type: String, default: "Browser" },
  userAgent: { type: String, default: "" },
  ip: { type: String, default: "" },
  city: { type: String, default: "" },
  trustDevice: { type: Boolean, default: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("OtpChallenge", otpChallengeSchema);
