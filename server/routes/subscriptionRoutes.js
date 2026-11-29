const express = require("express");
const crypto = require("crypto");
const Razorpay = require("razorpay");
const nodemailer = require("nodemailer");
const User = require("../models/User");
const Subscription = require("../models/Subscription");
const { authRequired } = require("../middleware/auth");

const router = express.Router();

const PLANS = {
  free: {
    id: "free",
    name: "Free",
    priceInr: 0,
    durationDays: 0,
    maxDownloadsPerDay: 1,
    maxWatchMinutes: 60,
    badge: "Starter",
    features: [
      "Standard streaming access",
      "1 video download per day",
      "60 mins daily watch quota",
    ],
  },
  bronze: {
    id: "bronze",
    name: "Bronze",
    priceInr: 99,
    durationDays: 30,
    maxDownloadsPerDay: 5,
    maxWatchMinutes: 240,
    badge: "Creator+",
    features: [
      "Up to 5 video downloads per day",
      "240 mins daily watch quota",
      "Ad-free viewing & email receipt",
    ],
  },
  silver: {
    id: "silver",
    name: "Silver",
    priceInr: 199,
    durationDays: 30,
    maxDownloadsPerDay: 20,
    maxWatchMinutes: 720,
    badge: "Pro",
    features: [
      "Up to 20 video downloads per day",
      "720 mins daily watch quota",
      "HD playback priority & invoices",
    ],
  },
  gold: {
    id: "gold",
    name: "Gold",
    priceInr: 499,
    durationDays: 30,
    maxDownloadsPerDay: 999,
    maxWatchMinutes: 99999,
    badge: "Unlimited",
    features: [
      "Unlimited video downloads",
      "Unlimited watch time",
      "Priority support & full billing history",
    ],
  },
};

function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

async function sendReceiptEmail(user, sub) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!host || !smtpUser || !smtpPass || !user?.email) return;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM || `"VideoHub Billing" <${smtpUser}>`,
      to: user.email,
      subject: `VideoHub Invoice ${sub.invoiceNumber} — ${PLANS[sub.plan]?.name || sub.plan} Plan`,
      text: `Thank you ${user.name}! Your ${PLANS[sub.plan]?.name} subscription (₹${sub.priceInr}) is active until ${
        sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString("en-IN") : "N/A"
      }. Invoice: ${sub.invoiceNumber}`,
    });
  } catch (err) {
    console.warn("Receipt email skipped:", err.message);
  }
}

async function syncUserSubscriptionExpiry(user) {
  if (!user) return null;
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
  return user;
}

// Public plans list
router.get("/plans", (_req, res) => {
  res.json({
    plans: Object.values(PLANS),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || "",
  });
});

// Current active plan for logged-in user (auto-downgrades expired plan)
router.get("/current", authRequired, async (req, res) => {
  try {
    const found = await User.findById(req.user.id).select("-password");
    if (!found) return res.status(404).json({ message: "User not found" });

    const user = await syncUserSubscriptionExpiry(found);
    const activePlanId = user.subscriptionPlan || "free";
    const planMeta = PLANS[activePlanId] || PLANS.free;

    res.json({
      plan: activePlanId,
      planDetails: planMeta,
      subscriptionExpiresAt: user.subscriptionExpiresAt || null,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load subscription", error: err.message });
  }
});

// Create Razorpay order (or sandbox order if keys not set)
router.post("/create-order", authRequired, async (req, res) => {
  try {
    const { planId } = req.body;
    const planMeta = PLANS[planId];
    if (!planMeta || planMeta.id === "free") {
      return res.status(400).json({ message: "Select a paid plan (bronze, silver, or gold)" });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const invoiceNumber = `INV-VH-${Date.now().toString(36).toUpperCase()}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    const rzp = getRazorpayClient();
    let orderId = `order_sandbox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let mode = "sandbox";

    if (rzp) {
      const order = await rzp.orders.create({
        amount: planMeta.priceInr * 100, // paise
        currency: "INR",
        receipt: invoiceNumber,
        notes: {
          userId: String(user._id),
          plan: planMeta.id,
        },
      });
      orderId = order.id;
      mode = "razorpay";
    }

    const sub = await Subscription.create({
      userId: user._id,
      plan: planMeta.id,
      priceInr: planMeta.priceInr,
      status: "created",
      razorpayOrderId: orderId,
      invoiceNumber,
      mode,
    });

    res.status(201).json({
      orderId,
      amountPaise: planMeta.priceInr * 100,
      priceInr: planMeta.priceInr,
      currency: "INR",
      plan: planMeta,
      invoiceNumber: sub.invoiceNumber,
      mode,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || "",
      customer: {
        name: user.name,
        email: user.email,
        contact: user.phone || "",
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to create payment order", error: err.message });
  }
});

// Verify payment & activate subscription
router.post("/verify-payment", authRequired, async (req, res) => {
  try {
    const {
      planId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      sandboxConfirm = false,
    } = req.body;

    const planMeta = PLANS[planId];
    if (!planMeta || planMeta.id === "free") {
      return res.status(400).json({ message: "Invalid subscription plan" });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    let verified = false;

    if (keySecret && razorpayOrderId && razorpayPaymentId && razorpaySignature) {
      const expected = crypto
        .createHmac("sha256", keySecret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest("hex");
      verified = expected === razorpaySignature;
      if (!verified) {
        return res.status(400).json({ message: "Invalid Razorpay payment signature" });
      }
    } else if (!keySecret && sandboxConfirm) {
      verified = true;
    } else {
      return res.status(400).json({ message: "Payment verification details missing" });
    }

    const now = new Date();
    const baseDate =
      user.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) > now
        ? new Date(user.subscriptionExpiresAt)
        : now;
    const expiresAt = new Date(baseDate.getTime() + planMeta.durationDays * 24 * 60 * 60 * 1000);

    await Subscription.updateMany(
      { userId: user._id, status: "active" },
      { $set: { status: "cancelled" } }
    );

    let sub = await Subscription.findOne({ razorpayOrderId, userId: user._id });
    if (!sub) {
      sub = new Subscription({
        userId: user._id,
        plan: planMeta.id,
        priceInr: planMeta.priceInr,
        invoiceNumber: `INV-VH-${Date.now().toString(36).toUpperCase()}`,
        mode: keySecret ? "razorpay" : "sandbox",
      });
    }

    sub.status = "active";
    sub.razorpayOrderId = razorpayOrderId || sub.razorpayOrderId;
    sub.razorpayPaymentId = razorpayPaymentId || `pay_sandbox_${Date.now()}`;
    sub.razorpaySignature = razorpaySignature || "sandbox_verified";
    sub.startedAt = now;
    sub.expiresAt = expiresAt;
    await sub.save();

    user.subscriptionPlan = planMeta.id;
    user.subscriptionExpiresAt = expiresAt;
    await user.save();

    await sendReceiptEmail(user, sub);

    res.json({
      message: `${planMeta.name} plan activated successfully!`,
      subscription: sub,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || "",
        channelName: user.channelName,
        preferredTheme: user.preferredTheme || "auto",
        subscriptionPlan: user.subscriptionPlan,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Payment verification failed", error: err.message });
  }
});

// User invoices / subscription history
router.get("/invoices", authRequired, async (req, res) => {
  try {
    const list = await Subscription.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(25);
    res.json({ invoices: list });
  } catch (err) {
    res.status(500).json({ message: "Failed to load invoices", error: err.message });
  }
});

module.exports = router;
