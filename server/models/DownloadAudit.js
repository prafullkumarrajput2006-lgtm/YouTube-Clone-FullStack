const mongoose = require("mongoose");

const downloadAuditSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    videoId: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true },
    videoTitle: { type: String, required: true, trim: true },
    fileSizeMb: { type: Number, default: 48 },
    planAtDownload: {
      type: String,
      enum: ["free", "bronze", "silver", "gold"],
      default: "free",
    },
    ip: { type: String, default: "" },
    device: { type: String, default: "" },
    status: {
      type: String,
      enum: ["allowed", "quota_exceeded"],
      default: "allowed",
    },
    dayKey: { type: String, required: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("DownloadAudit", downloadAuditSchema);
