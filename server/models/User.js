const mongoose = require("mongoose");

const trustedDeviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true },
    label: { type: String, default: "Browser Device" },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
    city: { type: String, default: "" },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const loginHistorySchema = new mongoose.Schema(
  {
    timestamp: { type: Date, default: Date.now },
    ip: { type: String, default: "" },
    city: { type: String, default: "" },
    device: { type: String, default: "" },
    deviceId: { type: String, default: "" },
    channel: { type: String, enum: ["none", "email", "sms"], default: "none" },
    status: {
      type: String,
      enum: ["success", "otp_required", "otp_verified", "failed"],
      default: "success",
    },
    reason: { type: String, default: "" },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: "", trim: true },
    password: { type: String, required: true, minlength: 6 },
    channelName: { type: String, required: true, trim: true },
    preferredTheme: {
      type: String,
      enum: ["auto", "light", "dark"],
      default: "auto",
    },
    subscriptionPlan: {
      type: String,
      enum: ["free", "bronze", "silver", "gold"],
      default: "free",
    },
    subscriptionExpiresAt: {
      type: Date,
      default: null,
    },
    trustedDevices: { type: [trustedDeviceSchema], default: [] },
    loginHistory: { type: [loginHistorySchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
