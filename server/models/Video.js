const mongoose = require("mongoose");

const replySchema = new mongoose.Schema(
  {
    userId: { type: String, default: "" },
    author: { type: String, required: true, trim: true },
    avatar: { type: String, default: "" },
    location: { type: String, default: "India (IST)" },
    message: { type: String, required: true, trim: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const reportSchema = new mongoose.Schema(
  {
    reportedBy: { type: String, required: true },
    reason: { type: String, enum: ["Spam", "Harassment", "Offensive"], default: "Spam" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const commentSchema = new mongoose.Schema(
  {
    userId: { type: String, default: "" },
    author: { type: String, required: true, trim: true },
    avatar: { type: String, default: "" },
    location: { type: String, default: "India (IST)" },
    language: { type: String, default: "English" },
    message: { type: String, required: true, trim: true },
    editHistory: { type: [String], default: [] },
    likes: { type: [String], default: [] },
    dislikes: { type: [String], default: [] },
    replies: { type: [replySchema], default: [] },
    reports: { type: [reportSchema], default: [] },
    flagged: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const videoSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    videoUrl: { type: String, required: true, trim: true },
    thumbnailUrl: {
      type: String,
      default: "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&q=80",
    },
    category: {
      type: String,
      enum: ["Tech", "Education", "Gaming", "Music", "Vlogs", "General"],
      default: "General",
    },
    channelName: { type: String, required: true, trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    isPremium: { type: Boolean, default: false },
    fileSizeMb: { type: Number, default: 48 },
    views: { type: Number, default: 0 },
    likes: { type: Number, default: 0 },
    likedBy: { type: [String], default: [] },
    comments: { type: [commentSchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Video", videoSchema);
