const crypto = require("crypto");
const express = require("express");
const Razorpay = require("razorpay");
const User = require("../models/User");
const Subscription = require("../models/Subscription");
const { authRequired } = require("../middleware/auth");
const { sendSubscriptionReceiptEmail } = require("../utils/otpMailer");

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
    maxDownloadsPerDay: 999999,
    maxWatchMinutes: 999999,
    badge: "Unlimited",
    features: [
      "Unlimited video downloads",
      "Unlimited watch time",
      "Priority support & full billing history",
    ],
  },
};

function getCycleMeta(basePrice, cycle) {
  const valid = ["monthly", "quarterly", "yearly"].includes(cycle) ? cycle : "monthly";
  if (basePrice === 0) return { billingCycle: "monthly", amountInr: 0, durationDays: 0 };
  if (valid === "quarterly") {
    return { billingCycle: "quarterly", amountInr: Math.round(basePrice * 3 * 0.9), durationDays: 90 };
  }
  if (valid === "yearly") {
    return { billingCycle: "yearly", amountInr: Math.round(basePrice * 12 * 0.8), durationDays: 365 };
  }
  return { billingCycle: "monthly", amountInr: basePrice, durationDays: 30 };
}

function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

function generateInvoiceNumber() {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `INV-VH-${stamp}-${rand}`;
}

async function syncUserExpiryIfNeeded(user) {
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

router.get("/plans", (req, res) => {
  res.json({ plans: Object.values(PLANS) });
});

router.get("/current", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    await syncUserExpiryIfNeeded(user);
    const planId = user.subscriptionPlan || "free";
    const planMeta = PLANS[planId] || PLANS.free;

    const latestActive = await Subscription.findOne({
      userId: user._id,
      status: "active",
    }).sort({ createdAt: -1 });

    res.json({
      plan: planId,
      planMeta,
      subscriptionExpiresAt: user.subscriptionExpiresAt,
      latestSubscription: latestActive,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load subscription status", error: err.message });
  }
});

router.post("/create-order", authRequired, async (req, res) => {
  try {
    const { planId, billingCycle } = req.body;
    const planMeta = PLANS[planId];
    if (!planMeta || planMeta.id === "free") {
      return res.status(400).json({ message: "Select a valid paid plan (bronze, silver, gold)" });
    }

    const cycleMeta = getCycleMeta(planMeta.priceInr, billingCycle);
    const invoiceNumber = generateInvoiceNumber();
    const rzp = getRazorpayClient();

    let orderId = `order_sim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let mode = "sandbox";

    if (rzp) {
      const order = await rzp.orders.create({
        amount: cycleMeta.amountInr * 100,
        currency: "INR",
        receipt: invoiceNumber,
        notes: {
          userId: String(req.user.id),
          planId: planMeta.id,
          billingCycle: cycleMeta.billingCycle,
        },
      });
      orderId = order.id;
      mode = "razorpay";
    }

    const sub = await Subscription.create({
      userId: req.user.id,
      plan: planMeta.id,
      billingCycle: cycleMeta.billingCycle,
      priceInr: cycleMeta.amountInr,
      currency: "INR",
      status: "pending",
      invoiceNumber,
      razorpayOrderId: orderId,
    });

    res.status(201).json({
      mode,
      orderId,
      amountInr: cycleMeta.amountInr,
      amountPaise: cycleMeta.amountInr * 100,
      currency: "INR",
      billingCycle: cycleMeta.billingCycle,
      durationDays: cycleMeta.durationDays,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || "",
      invoiceNumber,
      subscriptionId: sub._id,
      plan: planMeta,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to initialize payment order", error: err.message });
  }
});

router.post("/verify-payment", authRequired, async (req, res) => {
  try {
    const {
      planId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      sandboxConfirm,
    } = req.body;

    const planMeta = PLANS[planId];
    if (!planMeta || planMeta.id === "free") {
      return res.status(400).json({ message: "Invalid plan ID" });
    }

    const sub = await Subscription.findOne({
      userId: req.user.id,
      razorpayOrderId,
    });
    if (!sub) {
      return res.status(404).json({ message: "Pending order record not found" });
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (keySecret && !sandboxConfirm) {
      if (!razorpayPaymentId || !razorpaySignature) {
        return res.status(400).json({ message: "Missing Razorpay payment signature fields" });
      }
      const expectedSig = crypto
        .createHmac("sha256", keySecret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest("hex");

      if (expectedSig !== razorpaySignature) {
        sub.status = "failed";
        await sub.save();
        return res.status(400).json({ message: "Payment signature verification failed" });
      }
    }

    const durationDays =
      sub.billingCycle === "yearly" ? 365 : sub.billingCycle === "quarterly" ? 90 : planMeta.durationDays || 30;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

    await Subscription.updateMany(
      { userId: req.user.id, status: "active" },
      { $set: { status: "expired" } }
    );

    sub.status = "active";
    sub.razorpayPaymentId = razorpayPaymentId || `pay_sim_${Date.now()}`;
    sub.razorpaySignature = razorpaySignature || "sandbox_verified";
    sub.startedAt = now;
    sub.expiresAt = expiresAt;
    await sub.save();

    const user = await User.findById(req.user.id);
    if (user) {
      user.subscriptionPlan = planMeta.id;
      user.subscriptionExpiresAt = expiresAt;
      await user.save();

      await sendSubscriptionReceiptEmail({
        to: user.email,
        userName: user.name,
        planName: `${planMeta.name} (${sub.billingCycle})`,
        amountInr: sub.priceInr,
        invoiceNumber: sub.invoiceNumber,
        orderId: sub.razorpayOrderId,
        paymentId: sub.razorpayPaymentId,
        expiresAt,
      });
    }

    res.json({
      message: `${planMeta.name} subscription activated`,
      subscription: sub,
      user: user
        ? {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone || "",
            channelName: user.channelName,
            preferredTheme: user.preferredTheme || "auto",
            subscriptionPlan: user.subscriptionPlan,
            subscriptionExpiresAt: user.subscriptionExpiresAt,
          }
        : null,
    });
  } catch (err) {
    res.status(500).json({ message: "Payment verification error", error: err.message });
  }
});

router.post("/cancel", authRequired, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    await Subscription.updateMany(
      { userId: user._id, status: "active" },
      { $set: { status: "cancelled" } }
    );
    user.subscriptionPlan = "free";
    user.subscriptionExpiresAt = null;
    await user.save();

    res.json({
      message: "Subscription cancelled; reverted to Free plan.",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || "",
        channelName: user.channelName,
        preferredTheme: user.preferredTheme || "auto",
        subscriptionPlan: "free",
        subscriptionExpiresAt: null,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to cancel subscription", error: err.message });
  }
});

router.get("/invoices", authRequired, async (req, res) => {
  try {
    const invoices = await Subscription.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(25);
    res.json({ invoices });
  } catch (err) {
    res.status(500).json({ message: "Failed to load invoices", error: err.message });
  }
});

module.exports = router;
