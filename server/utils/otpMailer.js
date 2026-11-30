const nodemailer = require("nodemailer");

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "127.0.0.1";
}

function parseDeviceInfo(req) {
  const ua = String(req.headers["user-agent"] || "Unknown Browser");
  const isMobile = /mobile|android|iphone|ipad/i.test(ua);
  const isTablet = /ipad|tablet/i.test(ua);
  const deviceType = isTablet ? "Tablet" : isMobile ? "Mobile" : "Desktop";

  const os = /windows/i.test(ua)
    ? "Windows"
    : /mac os x|macintosh/i.test(ua)
    ? "macOS"
    : /android/i.test(ua)
    ? "Android"
    : /iphone|ipad|ios/i.test(ua)
    ? "iOS"
    : /linux/i.test(ua)
    ? "Linux"
    : "Unknown OS";

  let deviceModel = "Standard PC";
  if (/iphone/i.test(ua)) deviceModel = "Apple iPhone";
  else if (/ipad/i.test(ua)) deviceModel = "Apple iPad";
  else if (/sm-[a-z0-9]+/i.test(ua)) {
    const m = ua.match(/(sm-[a-z0-9]+)/i);
    deviceModel = m ? `Samsung ${m[1].toUpperCase()}` : "Samsung Galaxy";
  } else if (/pixel\s?[0-9a-z]+/i.test(ua)) {
    const m = ua.match(/(pixel\s?[0-9a-z]+)/i);
    deviceModel = m ? `Google ${m[1]}` : "Google Pixel";
  } else if (/macintosh/i.test(ua)) {
    deviceModel = "Apple Mac";
  } else if (/windows nt/i.test(ua)) {
    deviceModel = "Windows PC";
  }

  let browser = "Browser";
  if (/edg\//i.test(ua)) {
    const m = ua.match(/edg\/([\d.]+)/i);
    browser = `Edge ${m ? m[1].split(".")[0] : ""}`.trim();
  } else if (/opr\//i.test(ua)) {
    const m = ua.match(/opr\/([\d.]+)/i);
    browser = `Opera ${m ? m[1].split(".")[0] : ""}`.trim();
  } else if (/chrome\//i.test(ua) && !/chromium/i.test(ua)) {
    const m = ua.match(/chrome\/([\d.]+)/i);
    browser = `Chrome ${m ? m[1].split(".")[0] : ""}`.trim();
  } else if (/firefox\//i.test(ua)) {
    const m = ua.match(/firefox\/([\d.]+)/i);
    browser = `Firefox ${m ? m[1].split(".")[0] : ""}`.trim();
  } else if (/safari\//i.test(ua) && !/chrome/i.test(ua)) {
    const m = ua.match(/version\/([\d.]+)/i);
    browser = `Safari ${m ? m[1].split(".")[0] : ""}`.trim();
  }

  return {
    label: `${browser} on ${os} (${deviceType} • ${deviceModel})`,
    userAgent: ua.slice(0, 180),
    browser,
    os,
    deviceType,
    deviceModel,
  };
}

async function lookupGeoLocation(ip) {
  const cleanIp = String(ip || "").replace("::ffff:", "").trim();
  if (!cleanIp || cleanIp === "127.0.0.1" || cleanIp === "::1" || cleanIp.startsWith("192.168.")) {
    return {
      city: "Delhi",
      state: "Delhi",
      country: "India",
      formatted: "Delhi, Delhi, India (IST)",
    };
  }
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 2000);
    const resp = await fetch(`https://ipapi.co/${encodeURIComponent(cleanIp)}/json/`, {
      signal: controller.signal,
    });
    clearTimeout(t);
    if (resp.ok) {
      const d = await resp.json();
      if (d && !d.error && (d.city || d.region || d.country_name)) {
        const city = d.city || "Unknown City";
        const state = d.region || "Unknown State";
        const country = d.country_name || "India";
        return { city, state, country, formatted: `${city}, ${state}, ${country}` };
      }
    }
  } catch {}
  return {
    city: "Delhi",
    state: "Delhi",
    country: "India",
    formatted: "Delhi, Delhi, India (IST)",
  };
}

function maskDestination(channel, target) {
  if (!target) return "registered contact";
  if (channel === "sms") {
    const digits = target.replace(/\s+/g, "");
    return digits.length > 4 ? `••••••${digits.slice(-4)}` : digits;
  }
  const [name, domain] = target.split("@");
  if (!name || !domain) return target;
  return `${name.slice(0, 2)}***@${domain}`;
}

function createMailerTransport() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return null;
}

async function sendOtpNotification({ channel, toEmail, toPhone, otp, deviceLabel, ip }) {
  const transport = createMailerTransport();
  if (channel === "email" && transport && toEmail) {
    await transport.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: toEmail,
      subject: "VideoHub Login Verification Code (OTP)",
      text: `Your VideoHub login OTP is ${otp}. Requested from ${deviceLabel} (IP: ${ip}). Valid for 10 minutes.`,
    });
    return { delivered: true, mode: "smtp" };
  }
  console.log(`[OTP ${channel.toUpperCase()}] to=${channel === "sms" ? toPhone : toEmail} otp=${otp}`);
  return { delivered: true, mode: "console_fallback" };
}

async function sendSubscriptionReceiptEmail({
  to,
  userName,
  planName,
  amountInr,
  invoiceNumber,
  orderId,
  paymentId,
  expiresAt,
}) {
  const transport = createMailerTransport();
  const supportContact = process.env.SUPPORT_EMAIL || "support@videohub.in | +91-11-4000-2026";
  if (transport && to) {
    await transport.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: `VideoHub Subscription Receipt & Invoice — ${invoiceNumber}`,
      text: [
        `Hi ${userName},`,
        `Thank you for subscribing to VideoHub ${planName}.`,
        `Invoice Number: ${invoiceNumber}`,
        `Amount Paid: INR ${amountInr}`,
        `Order ID: ${orderId}`,
        `Payment ID: ${paymentId}`,
        `Valid Until: ${new Date(expiresAt).toLocaleDateString("en-IN")}`,
        `Support Contact: ${supportContact}`,
      ].join("\n"),
    });
  }
}

module.exports = {
  getClientIp,
  parseDeviceInfo,
  lookupGeoLocation,
  maskDestination,
  sendOtpNotification,
  sendSubscriptionReceiptEmail,
};
