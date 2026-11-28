const express = require("express");
const router = express.Router();
const Video = require("../models/Video");
const { authRequired } = require("../middleware/auth");

// Get all videos (search, category, sort, owner filter)
router.get("/", async (req, res) => {
  try {
    const { search, category, sort, owner } = req.query;
    const query = {};

    if (category && category !== "All") {
      query.category = category;
    }

    if (owner) {
      query.owner = owner;
    }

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

// Publish a new video (Protected)
router.post("/", authRequired, async (req, res) => {
  try {
    const { title, description, videoUrl, thumbnailUrl, category, channelName } = req.body;
    const video = new Video({
      title,
      description: description || "",
      videoUrl,
      thumbnailUrl,
      category: category || "General",
      channelName: (channelName && channelName.trim()) || req.user.channelName,
      owner: req.user.id,
    });
    const saved = await video.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ message: "Failed to publish video", error: err.message });
  }
});

// Update / Edit a video (Owner only)
router.put("/:id", authRequired, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    if (video.owner && video.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "You can only edit your own videos" });
    }

    const { title, description, videoUrl, thumbnailUrl, category, channelName } = req.body;
    if (title) video.title = title.trim();
    if (description !== undefined) video.description = description;
    if (videoUrl) video.videoUrl = videoUrl.trim();
    if (thumbnailUrl) video.thumbnailUrl = thumbnailUrl.trim();
    if (category) video.category = category;
    if (channelName) video.channelName = channelName.trim();
    if (!video.owner) video.owner = req.user.id;

    const updated = await video.save();
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: "Failed to update video", error: err.message });
  }
});

// Delete a video (Owner only)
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

// Increment view count when opened
router.patch("/:id/view", async (req, res) => {
  try {
    const updated = await Video.findByIdAndUpdate(
      req.params.id,
      { $inc: { views: 1 } },
      { new: true }
    );
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: "Error updating views" });
  }
});

// Toggle like (Protected)
router.patch("/:id/like", authRequired, async (req, res) => {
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
  } catch (err) {
    res.status(400).json({ message: "Error updating likes" });
  }
});

// Add a comment (Protected)
router.post("/:id/comments", authRequired, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Comment message is required" });
    }
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: "Video not found" });

    video.comments.unshift({
      userId: req.user.id,
      author: req.user.name,
      message: message.trim(),
    });
    await video.save();
    res.status(201).json(video);
  } catch (err) {
    res.status(400).json({ message: "Error posting comment" });
  }
});

module.exports = router;
