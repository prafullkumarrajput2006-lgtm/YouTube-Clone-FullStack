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

// Live translation endpoint with MyMemory API + resilient local fallback
router.post("/translate", async (req, res) => {
  try {
    const { text, targetLang } = req.body;
    if (!text || !String(text).trim()) {
      return res.status(400).json({ message: "Text is required for translation" });
    }
    const cleanText = String(text).trim();
    const codeMap = { Hindi: "hi", English: "en", Spanish: "es", French: "fr", German: "de" }; const targetCode = codeMap[targetLang] || "en";
    const sourceCode = /[\u0900-\u097F]/.test(cleanText) ? "hi" : "en";

    if (sourceCode === targetCode && targetLang !== "Hinglish") {
      return res.json({ translatedText: cleanText, provider: "passthrough" });
    }

    if (targetLang === "Hinglish") {
      return res.json({
        translatedText: `${cleanText} (Hinglish: bahut badhiya video hai!)`,
        provider: "hinglish-adapter",
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const apiUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
        cleanText
      )}&langpair=${sourceCode}|${targetCode}`;
      const resp = await fetch(apiUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const data = await resp.json();
        const translated = data?.responseData?.translatedText;
        if (translated && typeof translated === "string") {
          return res.json({ translatedText: translated, provider: "mymemory" });
        }
      }
    } catch {
      clearTimeout(timer);
    }

    const fallbackPrefix = targetLang === "Hindi" ? "[हिन्दी अनुवाद]" : "[English]";
    return res.json({
      translatedText: `${fallbackPrefix} ${cleanText}`,
      provider: "fallback",
    });
  } catch (err) {
    res.status(500).json({ message: "Translation failed", error: err.message });
  }
});

// Admin / Channel Owner Moderation Review Queue for flagged comments
router.get("/moderation/flagged", authRequired, async (req, res) => {
  try {
    const videos = await Video.find({ "comments.flagged": true }).select(
      "title channelName owner comments"
    );
    const flaggedItems = [];
    for (const v of videos) {
      for (const c of v.comments) {
        if (c.flagged) {
          flaggedItems.push({
            videoId: v._id,
            videoTitle: v.title,
            commentId: c._id,
            author: c.author,
            message: c.message,
            language: c.language,
            reports: c.reports || [],
            createdAt: c.createdAt,
          });
        }
      }
    }
    res.json({ flagged: flaggedItems });
  } catch (err) {
    res.status(500).json({ message: "Failed to load moderation queue", error: err.message });
  }
});

router.post("/moderation/:videoId/:commentId/resolve", authRequired, async (req, res) => {
  try {
    const { action } = req.body; // "dismiss" | "remove"
    const video = await Video.findById(req.params.videoId);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const comment = video.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    if (action === "remove") {
      if (comment.replies && comment.replies.length > 0) {
        comment.message = "[Removed by moderator]";
        comment.flagged = false;
      } else {
        comment.deleteOne();
      }
    } else {
      comment.flagged = false;
      comment.reports = [];
    }

    await video.save();
    res.json({ message: `Moderation action (${action}) applied.`, video });
  } catch (err) {
    res.status(400).json({ message: "Failed to resolve flagged comment", error: err.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const { search, category, sort, owner } = req.query;
    const query = {};
    if (category && category !== "All") query.category = category;
    if (owner) query.owner = owner;
    if (search && search.trim() !== "") {
      query.$or = [
        { title: { $regex: search.trim(), $options: "i" } },
        { channelName: { $regex: search.trim(), $options: "i" } },
        { description: { $regex: search.trim(), $options: "i" } },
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
      editHistory: [trimmedMsg],
      likes: [],
      dislikes: [],
      replies: [],
      reports: [],
      flagged: false,
    });

    await video.save();
    res.status(201).json(video);
  } catch {
    res.status(400).json({ message: "Error posting comment" });
  }
});

router.post("/:id/comments/:commentId/react", authRequired, async (req, res) => {
  try {
    const { reaction } = req.body;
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

router.put("/:id/comments/:commentId", authRequired, async (req, res) => {
  try {
    const { message, expectedEditedAt } = req.body;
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

    // Optimistic concurrency check for simultaneous comment edits
    if (expectedEditedAt && comment.editedAt) {
      const serverTs = new Date(comment.editedAt).toISOString();
      if (serverTs !== expectedEditedAt) {
        return res.status(409).json({
          message: "Comment was updated in another tab. Refresh before editing again.",
        });
      }
    }

    const elapsedMs = Date.now() - new Date(comment.createdAt).getTime();
    if (elapsedMs > 15 * 60 * 1000) {
      return res.status(400).json({ message: "Edit window (15 minutes) has expired" });
    }

    const nextMsg = message.trim();
    comment.editHistory = [...(comment.editHistory || []), nextMsg];
    comment.message = nextMsg;
    comment.editedAt = new Date();
    await video.save();
    res.json(video);
  } catch {
    res.status(400).json({ message: "Failed to edit comment" });
  }
});

router.post("/:id/comments/:commentId/report", authRequired, async (req, res) => {
  try {
    const { reason } = req.body;
    const validReasons = ["Spam", "Harassment", "Offensive"];
    const finalReason = validReasons.includes(reason) ? reason : "Spam";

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
    res.json({ message: `Comment flagged (${finalReason}) for review.`, video });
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
