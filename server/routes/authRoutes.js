const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const User = require("../models/User");
const OtpVerification = require("../models/OtpVerification");
const { authRequired } = require("../middleware/auth");
const {
  generateOtpCode,
  hashOtp,
  getClientIp,
  getCityFromHeaders,
  parseDeviceInfo,
  sendOtpNotification,
} = require("../utils/otpMailer");

const router = express.Router();

function signToken(user) {
  return jwt.sign(
    { id: user._id, name: user.name, email: user.email, channelName: user.channelName },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function buildUserPayload(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    channelName: user.channelName,
    preferredTheme: user.preferredTheme || "auto",
  };
}

function resolveDeviceId(req, bodyDeviceId) {
  if (typeof bodyDeviceId === "string" && bodyDeviceId.trim().length >= 6) {
    return bodyDeviceId.trim().slice(0, 120);
  }
  const ip = getClientIp(req);
  const { userAgent } = parseDeviceInfo(req);
  return crypto.createHash("sha256").update(`${ip}|${userAgent}`).digest("hex").slice(0, 24);
}

function appendLoginHistory(user, entry) {
  user.loginHistory = Array.isArray(user.loginHistory) ? user.loginHistory : [];
  user.loginHistory.unshift({
    timestamp: new Date(),
    ...entry,
  });
  if (user.loginHistory.length > 30) {
    user.loginHistory = user.loginHistory.slice(0, 30);
  }
}

function upsertTrustedDevice(user, { deviceId, label, userAgent, ip, city }) {
  user.trustedDevices = Array.isArray(user.trustedDevices) ? user.trustedDevices : [];
  const idx = user.trustedDevices.findIndex((d) => d.deviceId === deviceId);
  if (idx >= 0) {
    user.trustedDevices[idx].lastUsedAt = new Date();
    user.trustedDevices[idx].ip = ip;
    user.trustedDevices[idx].city = city;
    user.trustedDevices[idx].label = label;
  } else {
    user.trustedDevices.unshift({
      deviceId,
      label,
      userAgent,
      ip,
      city,
      lastUsedAt: new Date(),
    });
  }
  if (user.trustedDevices.length > 10) {
    user.trustedDevices = user.trustedDevices.slice(0, 10);
  }
}

router.post("/register", async (req, res) => {
  try {
    const { name, email, password, channelName, phone } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(400).json({ message: "An account with this email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const ip = getClientIp(req);
    const city = getCityFromHeaders(req, ip);
    const { label, userAgent } = parseDeviceInfo(req);
    const deviceId = resolveDeviceId(req, req.body.deviceId);

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: typeof phone === "string" ? phone.trim() : "",
      password: hashedPassword,
      channelName: (channelName && channelName.trim()) || name.trim(),
      preferredTheme: "auto",
      trustedDevices: [{ deviceId, label, userAgent, ip, city, lastUsedAt: new Date() }],
      loginHistory: [
        {
          timestamp: new Date(),
          ip,
          city,
          device: label,
          deviceId,
          channel: "none",
          status: "success",
          reason: "Account registered & device trusted",
        },
      ],
    });

    const token = signToken(user);
    res.status(201).json({
      token,
      user: buildUserPayload(user),
    });
  } catch (err) {
    res.status(500).json({ message: "Registration failed", error: err.message });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password, otpChannel = "email", trustDevice = true } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const ip = getClientIp(req);
    const city = getCityFromHeaders(req, ip);
    const { label, userAgent } = parseDeviceInfo(req);
    const deviceId = resolveDeviceId(req, req.body.deviceId);

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      appendLoginHistory(user, {
        ip,
        city,
        device: label,
        deviceId,
        channel: "none",
        status: "failed",
        reason: "Invalid credentials",
      });
      await user.save();
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isTrusted = Array.isArray(user.trustedDevices)
      ? user.trustedDevices.some((d) => d.deviceId === deviceId)
      : false;

    const chosenChannel = otpChannel === "sms" && user.phone ? "sms" : "email";
    const destination = chosenChannel === "sms" ? user.phone : user.email;

    if (!isTrusted || req.body.requireOtp === true) {
      const code = generateOtpCode();
      await OtpVerification.deleteMany({ userId: user._id, deviceId });

      const challenge = await OtpVerification.create({
        userId: user._id,
        channel: chosenChannel,
        destination,
        otpHash: hashOtp(code),
        deviceId,
        deviceLabel: label,
        userAgent,
        ip,
        city,
        trustDevice: Boolean(trustDevice),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      appendLoginHistory(user, {
        ip,
        city,
        device: label,
        deviceId,
        channel: chosenChannel,
        status: "otp_required",
        reason: "Unrecognized device/session — OTP verification sent",
      });
      await user.save();

      const notify = await sendOtpNotification({
        channel: chosenChannel,
        destination,
        code,
        deviceLabel: label,
        city,
      });

      return res.status(202).json({
        otpRequired: true,
        challengeId: challenge._id,
        channel: chosenChannel,
        maskedDestination:
          chosenChannel === "sms"
            ? destination.replace(/.(?=.{4})/g, "*")
            : destination.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => `${a}${"*".repeat(Math.max(b.length, 2))}${c}`),
        message: `OTP sent via ${chosenChannel.toUpperCase()} for verification.`,
        ...(notify.devOtp ? { devOtp: notify.devOtp } : {}),
      });
    }

    upsertTrustedDevice(user, { deviceId, label, userAgent, ip, city });
    appendLoginHistory(user, {
      ip,
      city,
      device: label,
      deviceId,
      channel: "none",
      status: "success",
      reason: "Verified trusted device",
    });
    await user.save();

    const token = signToken(user);
    res.json({
      token,
      user: buildUserPayload(user),
    });
  } catch (err) {
    res.status(500).json({ message: "Login failed", error: err.message });
  }
});

router.post("/verify-otp", async (req, res) => {
  try {
    const { challengeId, otp } = req.body;
    if (!challengeId || !otp) {
      return res.status(400).json({ message: "Challenge ID and 6-digit OTP are required" });
    }

    const challenge = await OtpVerification.findById(challengeId);
    if (!challenge) {
      return res.status(400).json({ message: "OTP expired or invalid. Please log in again." });
    }

    if (new Date() > new Date(challenge.expiresAt)) {
      await OtpVerification.deleteOne({ _id: challenge._id });
      return res.status(400).json({ message: "OTP has expired. Request a new code." });
    }

    if (challenge.attempts >= 5) {
      await OtpVerification.deleteOne({ _id: challenge._id });
      return res.status(429).json({ message: "Too many incorrect OTP attempts. Please log in again." });
    }

    const isMatch = hashOtp(String(otp).trim()) === challenge.otpHash;
    const user = await User.findById(challenge.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (!isMatch) {
      challenge.attempts += 1;
      await challenge.save();
      return res.status(400).json({
        message: `Invalid OTP. ${Math.max(0, 5 - challenge.attempts)} attempts remaining.`,
      });
    }

    if (challenge.trustDevice) {
      upsertTrustedDevice(user, {
        deviceId: challenge.deviceId,
        label: challenge.deviceLabel,
        userAgent: challenge.userAgent,
        ip: challenge.ip,
        city: challenge.city,
      });
    }

    appendLoginHistory(user, {
      ip: challenge.ip,
      city: challenge.city,
      device: challenge.deviceLabel,
      deviceId: challenge.deviceId,
      channel: challenge.channel,
      status: "otp_verified",
      reason: challenge.trustDevice ? "OTP verified & device added to trusted list" : "OTP verified (one-time session)",
    });
    await user.save();
    await OtpVerification.deleteOne({ _id: challenge._id });

    const token = signToken(user);
    res.json({
      token,
      user: buildUserPayload(user),
    });
  } catch (err) {
    res.status(500).json({ message: "OTP verification failed", error: err.message });
  }
});

router.post("/resend-otp", async (req, res) => {
  try {
    const { challengeId, channel } = req.body;
    const existing = challengeId ? await OtpVerification.findById(challengeId) : null;
    if (!existing) {
      return res.status(400).json({ message: "Active OTP session not found. Please log in again." });
    }

    const user = await User.findById(existing.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const nextChannel = channel === "sms" && user.phone ? "sms" : channel === "email" ? "email" : existing.channel;
    const destination = nextChannel === "sms" ? user.phone : user.email;
    const code = generateOtpCode();

    existing.channel = nextChannel;
    existing.destination = destination;
    existing.otpHash = hashOtp(code);
    existing.attempts = 0;
    existing.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await existing.save();

    const notify = await sendOtpNotification({
      channel: nextChannel,
      destination,
      code,
      deviceLabel: existing.deviceLabel,
      city: existing.city,
    });

    res.json({
      challengeId: existing._id,
      channel: nextChannel,
      message: `New OTP sent via ${nextChannel.toUpperCase()}.`,
      ...(notify.devOtp ? { devOtp: notify.devOtp } : {}),
    });
  } catch (err) {
    res.status(500).json({ message: "Could not resend OTP", error: err.message });
  }
});

router.get("/me", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(buildUserPayload(user));
  } catch (err) {
    res.status(500).json({ message: "Failed to load profile" });
  }
});

router.patch("/preferences", authRequired, async (req, res) => {
  try {
    const { preferredTheme, phone } = req.body;
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (["auto", "light", "dark"].includes(preferredTheme)) {
      user.preferredTheme = preferredTheme;
    }
    if (typeof phone === "string") {
      user.phone = phone.trim();
    }

    await user.save();
    res.json({ user: buildUserPayload(user) });
  } catch (err) {
    res.status(500).json({ message: "Failed to update preferences" });
  }
});

router.get("/security-activity", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("trustedDevices loginHistory phone preferredTheme");
    if (!user) return res.status(404).json({ message: "User not found" });

    res.json({
      preferredTheme: user.preferredTheme || "auto",
      phone: user.phone || "",
      trustedDevices: user.trustedDevices || [],
      loginHistory: user.loginHistory || [],
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load security activity" });
  }
});

router.delete("/trusted-devices/:deviceId", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.trustedDevices = (user.trustedDevices || []).filter(
      (d) => d.deviceId !== req.params.deviceId
    );
    await user.save();

    res.json({ trustedDevices: user.trustedDevices });
  } catch (err) {
    res.status(500).json({ message: "Failed to remove trusted device" });
  }
});

module.exports = router;
