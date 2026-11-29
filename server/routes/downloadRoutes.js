const express = require("express");
const User = require("../models/User");
const Video = require("../models/Video");
const Subscription = require("../models/Subscription");
const DownloadAudit = require("../models/DownloadAudit");
const { authRequired } = require("../middleware/auth");
const { getClientIp, parseDeviceInfo } = require("../utils/otpMailer");

const router = express.Router();

const DAILY_LIMITS = {
  free: 1,
  bronze: 5,
  silver: 20,
  gold: 999999,
};

function getIstDayKey(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value || "2026";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const d = parts.find((p) => p.type === "day")?.value || "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

async function resolveEffectivePlan(user) {
  const now = new Date();
  if (
    user.subscriptionPlan &&
    user.subscriptionPlan !== "free" &&
    user.subscriptionExpiresAt &&
    new Date(user.subscriptionExpiresAt) <= now
  ) {
    await Subscription.updateMany(
      { userId: user._id, status: "active", expiresAt: { $lte: now } },
      { $set: { status: "expired" } }
    );
    user.subscriptionPlan = "free";
    user.subscriptionExpiresAt = null;
    await user.save();
  }
  const plan = user.subscriptionPlan || "free";
  return {
    plan,
    dailyLimit: DAILY_LIMITS[plan] ?? DAILY_LIMITS.free,
  };
}

router.get("/quota", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const { plan, dailyLimit } = await resolveEffectivePlan(user);
    const dayKey = getIstDayKey();
    const usedToday = await DownloadAudit.countDocuments({
      userId: user._id,
      dayKey,
      status: "allowed",
    });

    const isUnlimited = dailyLimit >= 999999;
    const remaining = isUnlimited ? "Unlimited" : Math.max(0, dailyLimit - usedToday);

    res.json({
      plan,
      dailyLimit: isUnlimited ? "Unlimited" : dailyLimit,
      usedToday,
      remaining: isUnlimited ? "Unlimited" : remaining,
      dayKey,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load download quota", error: err.message });
  }
});

router.post("/:videoId", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const video = await Video.findById(req.params.videoId);
    if (!video) return res.status(404).json({ message: "Video not found" });

    const { deviceId, requireTrustedDevice } = req.body || {};
    if (requireTrustedDevice && Array.isArray(user.trustedDevices) && user.trustedDevices.length > 0) {
      const isTrusted = user.trustedDevices.some((d) => d.deviceId === deviceId);
      if (!isTrusted) {
        return res.status(403).json({
          code: "UNTRUSTED_DEVICE",
          message: "Downloads are restricted to your registered trusted devices.",
        });
      }
    }

    const { plan, dailyLimit } = await resolveEffectivePlan(user);
    const dayKey = getIstDayKey();
    const usedToday = await DownloadAudit.countDocuments({
      userId: user._id,
      dayKey,
      status: "allowed",
    });

    const ip = getClientIp(req);
    const { label: device } = parseDeviceInfo(req);
    const isUnlimited = dailyLimit >= 999999;
    const fileSizeMb = video.fileSizeMb || 48;

    const recentSame = await DownloadAudit.findOne({
      userId: user._id,
      videoId: video._id,
      status: "allowed",
      createdAt: { $gte: new Date(Date.now() - 2 * 60 * 1000) },
    }).sort({ createdAt: -1 });

    if (recentSame) {
      const remaining = isUnlimited ? "Unlimited" : Math.max(0, dailyLimit - usedToday);
      return res.json({
        allowed: true,
        duplicateWindow: true,
        downloadUrl: video.videoUrl,
        videoTitle: video.title,
        fileSizeMb,
        quota: {
          plan,
          dailyLimit: isUnlimited ? "Unlimited" : dailyLimit,
          usedToday,
          remaining,
        },
        message: "Duplicate download within 2 minutes re-used existing quota slot.",
      });
    }

    if (!isUnlimited && usedToday >= dailyLimit) {
      await DownloadAudit.create({
        userId: user._id,
        videoId: video._id,
        videoTitle: video.title,
        fileSizeMb,
        planAtDownload: plan,
        ip,
        device,
        status: "quota_exceeded",
        dayKey,
      });

      return res.status(403).json({
        code: "QUOTA_EXCEEDED",
        plan,
        dailyLimit,
        usedToday,
        remaining: 0,
        message: `Daily download limit (${dailyLimit}/day) reached for ${plan.toUpperCase()} plan.`,
      });
    }

    const audit = await DownloadAudit.create({
      userId: user._id,
      videoId: video._id,
      videoTitle: video.title,
      fileSizeMb,
      planAtDownload: plan,
      ip,
      device,
      status: "allowed",
      dayKey,
    });

    const nextUsed = usedToday + 1;
    const remaining = isUnlimited ? "Unlimited" : Math.max(0, dailyLimit - nextUsed);

    res.json({
      allowed: true,
      downloadUrl: video.videoUrl,
      videoTitle: video.title,
      fileSizeMb,
      auditId: audit._id,
      quota: {
        plan,
        dailyLimit: isUnlimited ? "Unlimited" : dailyLimit,
        usedToday: nextUsed,
        remaining,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Download request failed", error: err.message });
  }
});

router.get("/history", authRequired, async (req, res) => {
  try {
    const logs = await DownloadAudit.find({ userId: req.user.id })
      .populate("videoId", "thumbnailUrl videoUrl category channelName")
      .sort({ createdAt: -1 })
      .limit(30);
    res.json({ logs });
  } catch (err) {
    res.status(500).json({ message: "Failed to load download history", error: err.message });
  }
});

module.exports = router;
