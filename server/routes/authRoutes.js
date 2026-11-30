const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const OtpChallenge = require("../models/OtpChallenge");
const { authRequired } = require("../middleware/auth");
const {
  getClientIp,
  parseDeviceInfo,
  lookupGeoLocation,
  maskDestination,
  sendOtpNotification,
} = require("../utils/otpMailer");

const router = express.Router();

function signToken(user) {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      channelName: user.channelName,
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function serializeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    channelName: user.channelName,
    preferredTheme: user.preferredTheme || "auto",
    subscriptionPlan: user.subscriptionPlan || "free",
    subscriptionExpiresAt: user.subscriptionExpiresAt || null,
  };
}

function pushLoginHistory(user, entry) {
  user.loginHistory = [entry, ...(user.loginHistory || [])].slice(0, 25);
}

router.post("/register", async (req, res) => {
  try {
    const { name, email, password, channelName, phone, deviceId } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const cleanDeviceId =
      (deviceId && String(deviceId).trim()) ||
      `dev_${crypto.randomBytes(8).toString("hex")}`;
    const ip = getClientIp(req);
    const geo = await lookupGeoLocation(ip);
    const devInfo = parseDeviceInfo(req);

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: phone ? String(phone).trim() : "",
      passwordHash,
      channelName: (channelName && channelName.trim()) || `${name.trim()} Channel`,
      preferredTheme: "auto",
      subscriptionPlan: "free",
      trustedDevices: [
        {
          deviceId: cleanDeviceId,
          label: devInfo.label,
          userAgent: devInfo.userAgent,
          ip,
          city: geo.formatted,
          lastUsedAt: new Date(),
        },
      ],
      loginHistory: [
        {
          timestamp: new Date(),
          ip,
          city: geo.formatted,
          device: devInfo.label,
          deviceId: cleanDeviceId,
          channel: "password",
          status: "success",
          reason: "Account created & initial device trusted",
        },
      ],
    });

    const token = signToken(user);
    res.status(201).json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(500).json({ message: "Registration failed", error: err.message });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password, deviceId, otpChannel, trustDevice } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const ipFail = getClientIp(req);
      const geoFail = await lookupGeoLocation(ipFail);
      pushLoginHistory(user, {
        timestamp: new Date(),
        ip: ipFail,
        city: geoFail.formatted,
        device: parseDeviceInfo(req).label,
        deviceId: String(deviceId || ""),
        channel: "password",
        status: "failed_password",
        reason: "Invalid password attempt",
      });
      await user.save();
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const ip = getClientIp(req);
    const geo = await lookupGeoLocation(ip);
    const devInfo = parseDeviceInfo(req);
    const cleanDeviceId = (deviceId && String(deviceId).trim()) || "";
    const trustedMaxAgeMs = Number(process.env.TRUSTED_DEVICE_DAYS || 30) * 24 * 60 * 60 * 1000;

    const matchedDevice = cleanDeviceId
      ? (user.trustedDevices || []).find(
          (d) =>
            d.deviceId === cleanDeviceId &&
            Date.now() - new Date(d.lastUsedAt || 0).getTime() <= trustedMaxAgeMs
        )
      : null;

    if (matchedDevice && matchedDevice.ip === ip) {
      matchedDevice.lastUsedAt = new Date();
      matchedDevice.ip = ip;
      matchedDevice.city = geo.formatted;
      matchedDevice.label = devInfo.label;

      pushLoginHistory(user, {
        timestamp: new Date(),
        ip,
        city: geo.formatted,
        device: devInfo.label,
        deviceId: cleanDeviceId,
        channel: "trusted_device",
        status: "success",
        reason: "Trusted device & IP verified",
      });
      await user.save();

      const token = signToken(user);
      return res.json({
        token,
        user: serializeUser(user),
      });
    }

    const chosenChannel =
      otpChannel === "sms" && user.phone && user.phone.trim() ? "sms" : "email";
    const destination = chosenChannel === "sms" ? user.phone.trim() : user.email;
    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = await bcrypt.hash(otpCode, 8);
    const challengeDeviceId = cleanDeviceId || `dev_${crypto.randomBytes(8).toString("hex")}`;

    await OtpChallenge.deleteMany({ userId: user._id });

    const challenge = await OtpChallenge.create({
      userId: user._id,
      otpHash,
      channel: chosenChannel,
      destination,
      deviceId: challengeDeviceId,
      deviceLabel: devInfo.label,
      userAgent: devInfo.userAgent,
      ip,
      city: geo.formatted,
      trustDevice: trustDevice !== false,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const delivery = await sendOtpNotification({
      channel: chosenChannel,
      toEmail: user.email,
      toPhone: user.phone,
      otp: otpCode,
      deviceLabel: devInfo.label,
      ip,
    });

    pushLoginHistory(user, {
      timestamp: new Date(),
      ip,
      city: geo.formatted,
      device: devInfo.label,
      deviceId: challengeDeviceId,
      channel: chosenChannel,
      status: "otp_sent",
      reason: matchedDevice ? "New IP address or location detected" : "Unrecognized browser or device",
    });
    await user.save();

    const showDevOtp =
      process.env.NODE_ENV !== "production" || delivery.mode === "console_fallback";

    return res.status(202).json({
      otpRequired: true,
      challengeId: challenge._id,
      channel: chosenChannel,
      maskedDestination: maskDestination(chosenChannel, destination),
      devOtp: showDevOtp ? otpCode : undefined,
      message: `OTP sent via ${chosenChannel.toUpperCase()} to ${maskDestination(
        chosenChannel,
        destination
      )}`,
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

    const challenge = await OtpChallenge.findById(challengeId);
    if (!challenge) {
      return res.status(404).json({ message: "OTP session expired or not found. Please login again." });
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      await OtpChallenge.findByIdAndDelete(challengeId);
      return res.status(410).json({ message: "OTP expired. Please request a new login OTP." });
    }

    if (challenge.attempts >= 5) {
      await OtpChallenge.findByIdAndDelete(challengeId);
      return res.status(429).json({ message: "Too many failed OTP attempts. Please login again." });
    }

    const isMatch = await bcrypt.compare(String(otp).trim(), challenge.otpHash);
    if (!isMatch) {
      challenge.attempts += 1;
      await challenge.save();
      const userFail = await User.findById(challenge.userId);
      if (userFail) {
        pushLoginHistory(userFail, {
          timestamp: new Date(),
          ip: challenge.ip,
          city: challenge.city,
          device: challenge.deviceLabel,
          deviceId: challenge.deviceId,
          channel: challenge.channel,
          status: "otp_failed",
          reason: `Invalid OTP attempt (${challenge.attempts}/5)`,
        });
        await userFail.save();
      }
      return res.status(401).json({
        message: `Incorrect OTP. ${Math.max(0, 5 - challenge.attempts)} attempts remaining.`,
      });
    }

    const user = await User.findById(challenge.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (challenge.trustDevice) {
      const idx = (user.trustedDevices || []).findIndex((d) => d.deviceId === challenge.deviceId);
      const record = {
        deviceId: challenge.deviceId,
        label: challenge.deviceLabel,
        userAgent: challenge.userAgent,
        ip: challenge.ip,
        city: challenge.city,
        lastUsedAt: new Date(),
      };
      if (idx >= 0) {
        user.trustedDevices[idx] = record;
      } else {
        user.trustedDevices = [record, ...(user.trustedDevices || [])].slice(0, 10);
      }
    }

    pushLoginHistory(user, {
      timestamp: new Date(),
      ip: challenge.ip,
      city: challenge.city,
      device: challenge.deviceLabel,
      deviceId: challenge.deviceId,
      channel: challenge.channel,
      status: "success",
      reason: "OTP verified successfully",
    });

    await user.save();
    await OtpChallenge.findByIdAndDelete(challengeId);

    const token = signToken(user);
    res.json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(500).json({ message: "OTP verification failed", error: err.message });
  }
});

router.post("/resend-otp", async (req, res) => {
  try {
    const { challengeId, channel } = req.body;
    const challenge = await OtpChallenge.findById(challengeId);
    if (!challenge) {
      return res.status(404).json({ message: "OTP challenge expired. Please login again." });
    }

    const user = await User.findById(challenge.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const nextChannel =
      channel === "sms" && user.phone && user.phone.trim()
        ? "sms"
        : channel === "email"
        ? "email"
        : challenge.channel;

    const destination = nextChannel === "sms" ? user.phone.trim() : user.email;
    const otpCode = String(crypto.randomInt(100000, 999999));
    challenge.otpHash = await bcrypt.hash(otpCode, 8);
    challenge.channel = nextChannel;
    challenge.destination = destination;
    challenge.attempts = 0;
    challenge.expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await challenge.save();

    const delivery = await sendOtpNotification({
      channel: nextChannel,
      toEmail: user.email,
      toPhone: user.phone,
      otp: otpCode,
      deviceLabel: challenge.deviceLabel,
      ip: challenge.ip,
    });

    const showDevOtp =
      process.env.NODE_ENV !== "production" || delivery.mode === "console_fallback";

    res.json({
      challengeId: challenge._id,
      channel: nextChannel,
      maskedDestination: maskDestination(nextChannel, destination),
      devOtp: showDevOtp ? otpCode : undefined,
      message: `New OTP sent via ${nextChannel.toUpperCase()}`,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to resend OTP", error: err.message });
  }
});

router.get("/me", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ user: serializeUser(user) });
  } catch (err) {
    res.status(500).json({ message: "Failed to load profile", error: err.message });
  }
});

router.patch("/preferences", authRequired, async (req, res) => {
  try {
    const { preferredTheme, phone } = req.body;
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (preferredTheme && ["auto", "light", "dark"].includes(preferredTheme)) {
      user.preferredTheme = preferredTheme;
    }
    if (phone !== undefined) {
      user.phone = String(phone).trim();
    }

    await user.save();
    res.json({ user: serializeUser(user) });
  } catch (err) {
    res.status(500).json({ message: "Failed to update preferences", error: err.message });
  }
});

router.get("/security-activity", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    res.json({
      trustedDevices: user.trustedDevices || [],
      loginHistory: user.loginHistory || [],
      preferredTheme: user.preferredTheme || "auto",
      phone: user.phone || "",
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load security activity", error: err.message });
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
    res.json({
      message: "Trusted device removed",
      trustedDevices: user.trustedDevices,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to remove device", error: err.message });
  }
});

module.exports = router;
