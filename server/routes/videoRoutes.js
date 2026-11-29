const express = require("express");
const router = express.Router();
const Video = require("../models/Video");
const { authRequired } = require("../middleware/auth");

const BLOCKED_TERMS = [
  "idiot",
  "stupid",
  "dumb",
  "scam",
  "spam",
  "fake link",
  "free money",
  "click here to win",
  "chutiya",
  "bakwas",
  "gaali",
];

const recentCommentTracker = new Map();

function detectCommentLanguage(text, requestedLang) {
  const allowed = ["Auto", "English", "Hindi", "Hinglish"];
  if (requestedLang && allowed.includes(requestedLang) && requestedLang !== "Auto") {
    return requestedLang;
  }
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);
  const hinglishTokens =
    /\b(hai|hain|tha|thi|kya|kyun|kaise|acha|accha|bahut|bohot|bhai|yaar|video|mast|badhiya|nahi|mat|karo|karna)\b/i;

  if (hasDevanagari && hasLatin) return "Multilingual";
  if (hasDevanagari) return "Hindi";
  if (hasLatin && hinglishTokens.test(text)) return "Hinglish";
  return "English";
}

function moderateCommentText(text, userKey) {
  const lower = text.toLowerCase();
  for (const term of BLOCKED_TERMS) {
    if (lower.includes(term)) {
      return { blocked: true, message: `Moderation blocked restricted term: "${term}".` };
    }
  }

  const urls = text.match(/https?:\/\/\S+/gi) || [];
  if (urls.length >= 2) {
    return { blocked: true, message: "Spam filter blocked multiple links in a comment." };
  }

  // Repeated symbol or emoji flood check (8+ identical non-alphanumeric chars)
  if (/([^\w\s])\1{7,}/u.test(text)) {
    return { blocked: true, message: "Blocked repeated character/emoji flooding." };
  }

  const now = Date.now();
  const prev = recentCommentTracker.get(userKey) || { timestamps: [], lastText: "" };
  const recentTs = prev.timestamps.filter((t) => now - t < 30000);

  if (prev.lastText && prev.lastText.toLowerCase() === lower) {
    return { blocked: true, message: "Duplicate comment detected. Avoid posting identical messages." };
  }

  if (recentTs.length >= 4) {
    return {
      blocked: true,
      requireCaptcha: true,
      message: "Too many comments in 30 seconds. Solve CAPTCHA to continue.",
    };
  }

  recentTs.push(now);
  recentCommentTracker.set(userKey, { timestamps: recentTs, lastText: text });
  return { blocked: false };
}

router.get("/", async (req, res) => {
  try {
    const { search, category, sort, owner } = req.query;
    const query = {};
    if (category && category !== "All") query.category = category;
    if (owner) query.owner = owner;
    if (search && search.trim() !== "") {
      query.$or = [
        { title: { $regex: search.trim(),$options: "i" } },
        { channelName: { $regex: search.trim(),$options: "i" } },
        { description: { $regex: search.trim(),$options: "i" } },
      ];
    }

    let sortOption = { createdAt: -1 };
    if (sort === "views") sortOption = { views: -1, createdAt: -1 };
    if (sort === "likes") sortOption = { likes: -1, createdAt: -1 };

    const videos = await Video.find(query).sort(sortOption);
    res.json(videos);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch videos", error: err.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const video = await Video.findByIdAndUpdate(
      req.params.id,
      { $inc: { views: 1 } },
      { new: true }
    );
    if (!video) return res.status(404).json({ message: "Video not found" });
    res.json(video);
  } catch {
    res.status(400).json({ message: "Invalid video ID" });
  }
});

router.post("/", authRequired, async (req, res) => {
  try {
    const { title, description, videoUrl, thumbnailUrl, category, channelName, isPremium, fileSizeMb } =
      req.body;
    const video = new Video({
      title,
      description: description || "",
      videoUrl,
      thumbnailUrl:
        thumbnailUrl && thumbnailUrl.trim()
          ? thumbnailUrl.trim()
          : "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&q=80",
      category: category || "General",
      channelName: (channelName && channelName.trim()) || req.user.channelName,
      owner: req.user.id,
      isPremium: Boolean(isPremium),
      fileSizeMb: Number(fileSizeMb) > 0 ? Number(fileSizeMb) : 48,
    });
    const saved = await video.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ message: "Failed to publish video", error: err.message });
  }
});

router.put("/:id", authRequired, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });
    if (video.owner && video.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "You can only edit your own videos" });
    }

    const { title, description, videoUrl, thumbnailUrl, category, channelName, isPremium } = req.body;
    if (title) video.title = title.trim();
    if (description !== undefined) video.description = description;
    if (videoUrl) video.videoUrl = videoUrl.trim();
    if (thumbnailUrl) video.thumbnailUrl = thumbnailUrl.trim();
    if (category) video.category = category;
    if (channelName) video.channelName = channelName.trim();
    if (typeof isPremium === "boolean") video.isPremium = isPremium;
    if (!video.owner) video.owner = req.user.id;

    const updated = await video.save();
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: "Failed to update video", error: err.message });
  }
});

router.delete("/:id", authRequired, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });
    if (video.owner && video.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "You can only delete your own videos" });
    }
    await Video.findByIdAndDelete(req.params.id);
    res.json({ message: "Video deleted successfully", id: req.params.id });
  } catch (err) {
    res.status(400).json({ message: "Failed to delete video", error: err.message });
  }
});

router.post("/:id/like", authRequired, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const userId = req.user.id;
    const alreadyLiked = video.likedBy.some((id) => id.toString() === userId);
    if (alreadyLiked) {
      video.likedBy = video.likedBy.filter((id) => id.toString() !== userId);
      video.likes = Math.max(0, video.likes - 1);
    } else {
      video.likedBy.push(userId);
      video.likes += 1;
    }

    await video.save();
    res.json(video);
  } catch {
    res.status(400).json({ message: "Error updating likes" });
  }
});

router.post("/:id/comments", authRequired, async (req, res) => {
  try {
    const { message, language, location, captchaToken, captchaExpected } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Comment message is required" });
    }

    const trimmedMsg = message.trim();
    const userKey = `${req.user.id}:${req.params.id}`;
    const modCheck = moderateCommentText(trimmedMsg, userKey);

    if (modCheck.blocked) {
      if (modCheck.requireCaptcha) {
        if (!captchaToken || String(captchaToken).trim() !== String(captchaExpected || "").trim()) {
          return res.status(429).json({
            message: modCheck.message,
            requireCaptcha: true,
          });
        }
        recentCommentTracker.delete(userKey);
      } else {
        return res.status(400).json({ message: modCheck.message, moderated: true });
      }
    }

    const detectedLang = detectCommentLanguage(trimmedMsg, language);
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    video.comments.unshift({
      userId: req.user.id,
      author: req.user.name,
      avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(req.user.name)}`,
      location: (location && String(location).trim()) || "India (IST)",
      language: detectedLang,
      message: trimmedMsg,
      likes: [],
      dislikes: [],
      replies: [],
    });

    await video.save();
    res.status(201).json(video);
  } catch {
    res.status(400).json({ message: "Error posting comment" });
  }
});

// Like / Dislike a comment
router.post("/:id/comments/:commentId/react", authRequired, async (req, res) => {
  try {
    const { reaction } = req.body; // "like" | "dislike"
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    const uid = req.user.id;
    comment.likes = (comment.likes || []).filter((id) => id !== uid);
    comment.dislikes = (comment.dislikes || []).filter((id) => id !== uid);

    if (reaction === "like") comment.likes.push(uid);
    if (reaction === "dislike") comment.dislikes.push(uid);

    await video.save();
    res.json(video);
  } catch {
    res.status(400).json({ message: "Failed to react to comment" });
  }
});

// Reply to a comment
router.post("/:id/comments/:commentId/replies", authRequired, async (req, res) => {
  try {
    const { message, location } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Reply message is required" });
    }
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    comment.replies.push({
      userId: req.user.id,
      author: req.user.name,
      avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(req.user.name)}`,
      location: (location && String(location).trim()) || "India (IST)",
      message: message.trim(),
    });

    await video.save();
    res.status(201).json(video);
  } catch {
    res.status(400).json({ message: "Failed to post reply" });
  }
});

// Edit comment within 15 minutes
router.put("/:id/comments/:commentId", authRequired, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Updated comment cannot be empty" });
    }
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });
    if (comment.userId !== req.user.id) {
      return res.status(403).json({ message: "You can only edit your own comment" });
    }

    const elapsedMs = Date.now() - new Date(comment.createdAt).getTime();
    if (elapsedMs > 15 * 60 * 1000) {
      return res.status(400).json({ message: "Edit window (15 minutes) has expired" });
    }

    comment.message = message.trim();
    comment.editedAt = new Date();
    await video.save();
    res.json(video);
  } catch {
    res.status(400).json({ message: "Failed to edit comment" });
  }
});

// Report inappropriate comment (flags for review, does not auto-delete on dislikes)
router.post("/:id/comments/:commentId/report", authRequired, async (req, res) => {
  try {
    const { reason } = req.body;
    const validReasons = ["Spam", "Harassment", "Offensive"];
    const finalReason = validReasons.includes(reason) ? reason : "Offensive";

    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    const alreadyReported = (comment.reports || []).some((r) => r.reportedBy === req.user.id);
    if (alreadyReported) {
      return res.status(400).json({ message: "You have already reported this comment." });
    }

    comment.reports.push({
      reportedBy: req.user.id,
      reason: finalReason,
    });
    comment.flagged = true;
    await video.save();
    res.json({ message: "Comment flagged for moderation review.", video });
  } catch {
    res.status(400).json({ message: "Failed to report comment" });
  }
});

router.delete("/:id/comments/:commentId", authRequired, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    const isCommentAuthor = comment.userId && comment.userId.toString() === req.user.id;
    const isVideoOwner = video.owner && video.owner.toString() === req.user.id;
    if (!isCommentAuthor && !isVideoOwner) {
      return res.status(403).json({ message: "Not authorized to remove this comment" });
    }

    // Preserve replies if parent comment has replies
    if (comment.replies && comment.replies.length > 0) {
      comment.message = "[Comment removed by user]";
      comment.editedAt = new Date();
    } else {
      comment.deleteOne();
    }

    await video.save();
    res.json(video);
  } catch {
    res.status(400).json({ message: "Error removing comment" });
  }
});

module.exports = router;
